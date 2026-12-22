// ffmpeg.wasm en el navegador: carga el motor y convierte un tramo del video en un MP4. El video no se sube ni se copia
// entero: ffmpeg lee del `File` solo las partes que necesita (WORKERFS, que por dentro usa `File.slice`).
//
// - Cada clip usa un motor nuevo que se cierra al terminar. Es la forma segura de devolver la memoria (el multihilo
//   reserva 1 GB) y de que un clip que falla no estropee el siguiente. Abrirlo tarda menos de un segundo.
// - Con aislamiento entre orígenes se usa el motor de varios hilos. Si no carga, se cae o se queda mudo, el clip se
//   repite con el de un hilo, y el resto de la sesión también.
// - Cancelar cierra el worker: es inmediato y no deja nada a medias.

import { FFmpeg } from '@ffmpeg/ffmpeg';
import singleCoreUrl from '@ffmpeg/core?url';
import singleWasm from '@ffmpeg/core/wasm?chunks';
import multiCoreUrl from '@ffmpeg/core-mt?url';
import multiWasm from '@ffmpeg/core-mt/wasm?chunks';
import boldUrl from '@expo-google-fonts/dm-sans/700Bold/DMSans_700Bold.ttf?url';
import extraBoldUrl from '@expo-google-fonts/dm-sans/800ExtraBold/DMSans_800ExtraBold.ttf?url';
import { renderArgs, type RenderSpec } from '@/core/render/command';
import { loadLargeFile, type LargeFile } from '@/storage/large-file';

export type EngineKind = 'multi' | 'single';

// Los dos archivos se llaman igual en sus paquetes y el nombre es la clave con la que se guardan.
const ENGINES: Record<EngineKind, { coreUrl: string; wasm: LargeFile }> = {
  multi: { coreUrl: multiCoreUrl, wasm: { ...multiWasm, name: 'ffmpeg-core-mt.wasm' } },
  single: { coreUrl: singleCoreUrl, wasm: { ...singleWasm, name: 'ffmpeg-core.wasm' } },
};

/** Sin noticias de ffmpeg durante este tiempo se da por colgado (mientras trabaja escribe varias veces por segundo). */
const SILENCE_MS = 90_000;
const LOG_LINES = 40;

export class RenderError extends Error {
  constructor(
    message: string,
    /** Las últimas líneas de ffmpeg, para copiar en un reporte. No llevan el nombre del archivo. */
    readonly log: string,
    /** false = ffmpeg terminó y rechazó el video: repetirlo con otro motor daría lo mismo. */
    readonly engineFailed: boolean,
  ) {
    super(message);
    this.name = 'RenderError';
  }
}

let multiFailed = false;

export const preferredEngine = (): EngineKind =>
  globalThis.crossOriginIsolated && !multiFailed ? 'multi' : 'single';

/** Lo que hay que bajar la primera vez, en bytes (sin comprimir). */
export const engineBytes = (): number => ENGINES[preferredEngine()].wasm.size;

export type EngineCallbacks = {
  signal?: AbortSignal;
  onDownload?: (loaded: number, total: number) => void;
  /** Segundos de clip ya hechos. */
  onProgress?: (seconds: number) => void;
};

type Job = {
  prepare?: (ffmpeg: FFmpeg) => Promise<void>;
  args: string[];
  output: string;
};

/** Abre un motor, corre un comando, devuelve el archivo que produjo y cierra el motor. */
async function runOnce(
  kind: EngineKind,
  job: Job,
  { signal, onDownload, onProgress }: EngineCallbacks,
): Promise<Uint8Array<ArrayBuffer>> {
  const { coreUrl, wasm } = ENGINES[kind];
  const bytes = await loadLargeFile(wasm, { signal, onProgress: onDownload });
  const wasmURL = URL.createObjectURL(new Blob([bytes], { type: 'application/wasm' }));
  const ffmpeg = new FFmpeg();
  const log: string[] = [];
  let heardAt = performance.now();
  let stuck = false;

  ffmpeg.on('log', ({ message }) => {
    heardAt = performance.now();
    log.push(message);
    if (log.length > LOG_LINES) log.shift();
  });
  ffmpeg.on('progress', ({ time }) => {
    heardAt = performance.now();
    onProgress?.(Math.max(0, time / 1e6));
  });
  const watchdog = setInterval(() => {
    if (performance.now() - heardAt < SILENCE_MS) return;
    stuck = true;
    ffmpeg.terminate();
  }, 2000);
  const onAbort = () => ffmpeg.terminate();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    await ffmpeg.load({ coreURL: new URL(coreUrl, location.href).href, wasmURL });
    await job.prepare?.(ffmpeg);
    const code = await ffmpeg.exec(job.args);
    if (code !== 0)
      throw new RenderError(`ffmpeg terminó con código ${code}`, log.join('\n'), false);
    const file = await ffmpeg.readFile(job.output);
    if (typeof file === 'string' || file.length === 0)
      throw new RenderError('ffmpeg no produjo ningún archivo', log.join('\n'), false);
    return file as Uint8Array<ArrayBuffer>;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof RenderError) throw error;
    const reason = stuck
      ? 'ffmpeg dejó de responder'
      : error instanceof Error
        ? error.message
        : String(error);
    throw new RenderError(reason, log.join('\n'), true);
  } finally {
    clearInterval(watchdog);
    signal?.removeEventListener('abort', onAbort);
    URL.revokeObjectURL(wasmURL);
    ffmpeg.terminate();
  }
}

async function run(job: Job, callbacks: EngineCallbacks) {
  const kind = preferredEngine();
  try {
    return { bytes: await runOnce(kind, job, callbacks), engine: kind };
  } catch (error) {
    if (kind === 'single' || !(error instanceof RenderError) || !error.engineFailed) throw error;
    multiFailed = true;
    callbacks.onProgress?.(0);
    return { bytes: await runOnce('single', job, callbacks), engine: 'single' as const };
  }
}

const INPUT_DIR = '/input';
const FONTS_DIR = '/fonts';
const FONTS = { 'bold.ttf': boldUrl, 'extra-bold.ttf': extraBoldUrl };
const SUBTITLES = '/subtitles.ass';
const OUTPUT = '/clip.mp4';

async function fetchBytes(url: string, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`No se pudo cargar una fuente (HTTP ${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Renderiza un clip. `ass` es el archivo de subtítulos (`buildAss`), o null si no lleva. */
export async function renderClip(
  source: File,
  spec: RenderSpec,
  ass: string | null,
  callbacks: EngineCallbacks = {},
): Promise<{ blob: Blob; engine: EngineKind }> {
  const subtitles = spec.mode === 'precise' ? ass : null;
  const job: Job = {
    async prepare(ffmpeg) {
      await ffmpeg.createDir(INPUT_DIR);
      // Con nombre propio: el del usuario puede traer caracteres que ffmpeg interpreta.
      await ffmpeg.mount(
        'WORKERFS' as Parameters<FFmpeg['mount']>[0],
        { blobs: [{ name: 'source', data: source }] },
        INPUT_DIR,
      );
      if (subtitles === null) return;
      await ffmpeg.createDir(FONTS_DIR);
      for (const [name, url] of Object.entries(FONTS))
        await ffmpeg.writeFile(`${FONTS_DIR}/${name}`, await fetchBytes(url, callbacks.signal));
      await ffmpeg.writeFile(SUBTITLES, new TextEncoder().encode(subtitles));
    },
    args: renderArgs(spec, {
      input: `${INPUT_DIR}/source`,
      output: OUTPUT,
      fonts: FONTS_DIR,
      subtitles: subtitles === null ? undefined : SUBTITLES,
    }),
    output: OUTPUT,
  };
  const { bytes, engine } = await run(job, callbacks);
  return { blob: new Blob([bytes], { type: 'video/mp4' }), engine };
}

/** Prueba corta para el diagnóstico: codifica un segundo de imagen y sonido inventados. */
export async function testEngine(
  callbacks: EngineCallbacks = {},
): Promise<{ engine: EngineKind; seconds: number }> {
  const started = performance.now();
  const { engine } = await run(
    {
      args: [
        ...['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25:duration=1'],
        ...['-f', 'lavfi', '-i', 'sine=duration=1'],
        ...['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac'],
        OUTPUT,
      ],
      output: OUTPUT,
    },
    callbacks,
  );
  return { engine, seconds: (performance.now() - started) / 1000 };
}
