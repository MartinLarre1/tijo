import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { LARGE_FILE_CACHE, loadLargeFile, type LargeFile } from '../../src/storage/large-file';
import { splitBytes } from '../../vite-plugins/split-files';

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const DATA = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) % 251);

/** El mismo reparto que hace el build, con trozos de 400 bytes: 400 + 400 + 200. */
function split(data = DATA, name = 'motor.wasm') {
  const parts = splitBytes(name, data, 400);
  const served = new Map(parts.map((part) => [`/assets/${part.fileName}`, part.bytes]));
  const file: LargeFile = {
    name,
    size: data.length,
    sha256: hash(data),
    parts: parts.map((part) => ({
      url: `/assets/${part.fileName}`,
      size: part.bytes.length,
      sha256: part.sha256,
    })),
  };
  return { file, served };
}

/** Caché del navegador en memoria: solo lo que usa el módulo. */
function memoryCaches() {
  const entries = new Map<string, Response>();
  const urlOf = (key: RequestInfo | URL) => (key instanceof Request ? key.url : (key as string));
  const cache = {
    match: (key: RequestInfo) => Promise.resolve(entries.get(urlOf(key))?.clone()),
    put: (key: RequestInfo, response: Response) => {
      entries.set(urlOf(key), response);
      return Promise.resolve();
    },
    delete: (key: RequestInfo) => Promise.resolve(entries.delete(urlOf(key))),
    keys: () => Promise.resolve([...entries.keys()].map((url) => new Request(url))),
  };
  const open = vi.fn(() => Promise.resolve(cache));
  return { entries, open, storage: { open } as unknown as CacheStorage };
}

type Answer = (url: string, init: RequestInit) => Response | Promise<Response>;
const network = (answer: Answer) =>
  vi.fn((url: RequestInfo | URL, init: RequestInit = {}) =>
    Promise.resolve(answer(url as string, init)),
  );
const serve =
  (served: Map<string, Uint8Array>): Answer =>
  (url) =>
    new Response(served.get(url)?.slice() ?? null, { status: served.has(url) ? 200 : 404 });
const html = () => new Response('<!doctype html><title>Tijo</title>', { status: 200 });

describe('loadLargeFile', () => {
  it('une los trozos en orden aunque lleguen al revés, e informa el avance', async () => {
    const { file, served } = split();
    const fetchFn = network(async (url, init) => {
      const index = file.parts.findIndex((part) => part.url === url);
      await new Promise((done) => setTimeout(done, (file.parts.length - index) * 10));
      return serve(served)(url, init);
    });
    const seen: number[] = [];
    const buffer = await loadLargeFile(file, {
      fetchFn,
      cacheStorage: null,
      onProgress: (loaded, total) => {
        expect(total).toBe(1000);
        seen.push(loaded);
      },
    });
    expect(new Uint8Array(buffer)).toEqual(DATA);
    expect(seen.at(-1)).toBe(1000);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
  });

  it('un manifiesto con los trozos en otro orden se rechaza', async () => {
    const { file, served } = split();
    const swapped = { ...file, parts: [file.parts[1]!, file.parts[0]!, file.parts[2]!] };
    await expect(
      loadLargeFile(swapped, { fetchFn: network(serve(served)), cacheStorage: null }),
    ).rejects.toThrow(/no coinciden con el original/);
  });

  it('si llega el HTML de la SPA en vez del trozo, lo pide otra vez sin la caché del navegador', async () => {
    const { file, served } = split();
    const bad = file.parts[1]!.url;
    const fetchFn = network((url, init) =>
      url === bad && init.cache !== 'reload' ? html() : serve(served)(url, init),
    );
    const buffer = await loadLargeFile(file, { fetchFn, cacheStorage: null });
    expect(new Uint8Array(buffer)).toEqual(DATA);
    expect(fetchFn.mock.calls.map(([, init]) => init?.cache).sort()).toEqual([
      'default',
      'default',
      'default',
      'reload',
    ]);
  });

  it.each<[string, (part: Uint8Array) => Response, RegExp]>([
    ['hash incorrecto', (part) => new Response(part.map((byte) => byte ^ 1)), /no coincide/],
    ['descarga cortada', (part) => new Response(part.slice(0, 50)), /incompleto \(50 de 200\)/],
    ['de más', (part) => new Response(new Uint8Array(part.length + 1)), /más grande/],
    ['error del servidor', () => new Response('', { status: 503 }), /HTTP 503/],
  ])('%s: lo intenta dos veces, falla y no guarda nada', async (_name, damage, message) => {
    const { file, served } = split();
    const { entries, storage } = memoryCaches();
    const last = file.parts[2]!.url;
    const fetchFn = network((url, init) =>
      url === last ? damage(served.get(url)!) : serve(served)(url, init),
    );
    await expect(loadLargeFile(file, { fetchFn, cacheStorage: storage })).rejects.toThrow(message);
    expect(fetchFn.mock.calls.filter(([url]) => url === last)).toHaveLength(2);
    expect(entries.size).toBe(0);
  });

  it('se corta la red a mitad de un trozo: reintenta y termina bien', async () => {
    const { file, served } = split();
    let cuts = 0;
    const fetchFn = network((url, init) => {
      if (url !== file.parts[0]!.url || cuts++ > 0) return serve(served)(url, init);
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(served.get(url)!.slice(0, 100));
            setTimeout(() => controller.error(new TypeError('network error')), 5);
          },
        }),
      );
    });
    const buffer = await loadLargeFile(file, { fetchFn, cacheStorage: null });
    expect(new Uint8Array(buffer)).toEqual(DATA);
  });

  it('cancelar corta todas las descargas, no reintenta y no guarda nada', async () => {
    const { file } = split();
    const { entries, storage } = memoryCaches();
    const abort = new AbortController();
    const fetchFn = network(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error));
        }),
    );
    const pending = loadLargeFile(file, { fetchFn, cacheStorage: storage, signal: abort.signal });
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(3));
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(entries.size).toBe(0);

    await expect(loadLargeFile(file, { fetchFn, signal: abort.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('la segunda vez sale de la caché, sin red; una copia dañada se descarta', async () => {
    const { file, served } = split();
    const { entries, storage, open } = memoryCaches();
    const fetchFn = network(serve(served));
    await loadLargeFile(file, { fetchFn, cacheStorage: storage });
    expect(open).toHaveBeenCalledWith(LARGE_FILE_CACHE);
    const onProgress = vi.fn();
    const again = await loadLargeFile(file, { fetchFn, cacheStorage: storage, onProgress });
    expect(new Uint8Array(again)).toEqual(DATA);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(onProgress).not.toHaveBeenCalled();

    const [key] = entries.keys();
    entries.set(key!, new Response(new Uint8Array(1000)));
    expect(new Uint8Array(await loadLargeFile(file, { fetchFn, cacheStorage: storage }))).toEqual(
      DATA,
    );
    expect(fetchFn).toHaveBeenCalledTimes(6);
  });

  it('una versión nueva reemplaza a la vieja, sin tocar los otros archivos', async () => {
    const { entries, storage } = memoryCaches();
    for (const { file, served } of [split(), split(DATA, 'otro.wasm'), split(DATA.slice(0, 900))])
      await loadLargeFile(file, { fetchFn: network(serve(served)), cacheStorage: storage });
    expect(entries.size).toBe(2);
  });

  it('sin poder usar la caché (modo privado, disco lleno) funciona igual', async () => {
    const { file, served } = split();
    const storage = {
      open: () => Promise.reject(new DOMException('no', 'SecurityError')),
    } as unknown as CacheStorage;
    const buffer = await loadLargeFile(file, {
      fetchFn: network(serve(served)),
      cacheStorage: storage,
    });
    expect(new Uint8Array(buffer)).toEqual(DATA);
  });
});
