// Descarga un archivo que el build partió en trozos (`import x from '...?chunks'`, ver vite-plugins/split-files.ts), lo
// une, comprueba que esté intacto y lo guarda en Cache Storage. Lo usa ONNX Runtime; en la Fase 8, también ffmpeg.
//
// Por qué no basta con mirar el código de estado: el sitio es una SPA, así que si un trozo no existe (por ejemplo, justo
// mientras se publica una versión nueva) el servidor contesta 200 con el HTML de la portada, y con caché de un año por
// estar en /assets/. Por eso manda el hash, y el segundo intento se salta la caché del navegador.

export type LargeFile = {
  name: string;
  size: number;
  /** SHA-256 del archivo entero, en hexadecimal. */
  sha256: string;
  /** En orden: unidos dan el archivo. */
  parts: readonly { url: string; size: number; sha256: string }[];
};

export type LargeFileOptions = {
  signal?: AbortSignal;
  /** Bytes ya descargados (descomprimidos) y total. No se llama si el archivo estaba guardado. */
  onProgress?: (loaded: number, total: number) => void;
  fetchFn?: typeof fetch;
  /** `null` = sin guardar (hay navegadores que lo prohíben en modo privado). */
  cacheStorage?: CacheStorage | null;
};

export const LARGE_FILE_CACHE = 'tijo-large-files';

type Bytes = Uint8Array<ArrayBuffer>;

async function sha256(bytes: Bytes): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Solo es la clave de la caché: nunca se pide a la red.
const cacheKey = (file: LargeFile) =>
  `https://tijo.invalid/${encodeURIComponent(file.name)}?sha256=${file.sha256}`;

async function readCached(file: LargeFile, storage: CacheStorage): Promise<Bytes | null> {
  try {
    const cache = await storage.open(LARGE_FILE_CACHE);
    const response = await cache.match(cacheKey(file));
    if (!response) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length === file.size && (await sha256(bytes)) === file.sha256) return bytes;
    await cache.delete(cacheKey(file));
  } catch {
    // Sin caché (modo privado, disco lleno, dañada): se descarga.
  }
  return null;
}

async function writeCached(file: LargeFile, bytes: Bytes, storage: CacheStorage): Promise<void> {
  try {
    const cache = await storage.open(LARGE_FILE_CACHE);
    // Primero se quitan las versiones anteriores del mismo archivo, para no ocupar el doble.
    const prefix = cacheKey(file).split('?')[0] + '?';
    for (const request of await cache.keys()) {
      if (request.url.startsWith(prefix)) await cache.delete(request);
    }
    await cache.put(cacheKey(file), new Response(bytes));
  } catch {
    // No poder guardarlo no impide usarlo: la próxima vez se descarga otra vez.
  }
}

/** Descarga los trozos, los une y devuelve el archivo comprobado. Cancelar lanza `AbortError`. */
export async function loadLargeFile(
  file: LargeFile,
  { signal, onProgress, fetchFn = fetch, cacheStorage }: LargeFileOptions = {},
): Promise<ArrayBuffer> {
  signal?.throwIfAborted();
  const storage = cacheStorage === undefined ? (globalThis.caches ?? null) : cacheStorage;
  const cached = storage && (await readCached(file, storage));
  signal?.throwIfAborted();
  if (cached) return cached.buffer;

  const bytes = new Uint8Array(file.size);
  const loaded = file.parts.map(() => 0);
  // Si un trozo falla del todo, o la persona cancela, se cortan los demás.
  const stop = new AbortController();
  const onAbort = () => stop.abort(signal?.reason);
  signal?.addEventListener('abort', onAbort, { once: true });

  const readPart = async (index: number, target: Bytes, cache: RequestCache) => {
    const part = file.parts[index]!;
    const fail = (why: string) => new Error(`${file.name}, trozo ${index + 1}: ${why}`);
    const response = await fetchFn(part.url, { cache, signal: stop.signal });
    if (!response.ok || !response.body) throw fail(`HTTP ${response.status}`);
    const reader = response.body.getReader();
    let offset = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > target.length) {
        await reader.cancel();
        throw fail('llegó más grande de lo esperado');
      }
      target.set(value, offset);
      offset += value.length;
      loaded[index] = offset;
      onProgress?.(
        loaded.reduce((sum, n) => sum + n, 0),
        file.size,
      );
    }
    if (offset !== target.length) throw fail(`llegó incompleto (${offset} de ${target.length})`);
    if ((await sha256(target)) !== part.sha256) throw fail('el contenido no coincide');
  };

  try {
    let start = 0;
    await Promise.all(
      file.parts.map(async (part, index) => {
        const target = bytes.subarray(start, (start += part.size));
        try {
          await readPart(index, target, 'default');
        } catch {
          stop.signal.throwIfAborted();
          loaded[index] = 0;
          await readPart(index, target, 'reload');
        }
      }),
    );
    if ((await sha256(bytes)) !== file.sha256)
      throw new Error(`${file.name}: los trozos unidos no coinciden con el original`);
  } catch (error) {
    stop.abort();
    signal?.throwIfAborted();
    throw error;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  if (storage) await writeCached(file, bytes, storage);
  signal?.throwIfAborted();
  return bytes.buffer;
}
