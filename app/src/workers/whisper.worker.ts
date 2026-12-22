// Worker de Whisper: carga el modelo con transformers.js y transcribe audio con tiempos por palabra.
// Corre aparte de la página para no congelarla. El audio del usuario NUNCA sale del navegador: lo único que
// se descarga es el modelo (desde Hugging Face, una sola vez; después queda en Cache Storage).
//
// Los mensajes están definidos en `providers/transcription/protocol.ts`.

import { env, pipeline } from '@huggingface/transformers';
// ONNX Runtime necesita dos archivos (un módulo y un .wasm). Por defecto transformers.js los pide a un CDN
// (jsDelivr); aquí se sirven desde nuestro propio sitio, con nombre con hash (`/assets/*`, caché de un año).
import ortFactoryUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
// El .wasm pesa más que el máximo por archivo del alojamiento: el build lo parte y aquí se une (`?chunks`).
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?chunks';
import {
  WHISPER_DTYPES,
  WHISPER_MODELS,
  type WhisperDevice,
  type WhisperModelId,
} from '@/providers/transcription/models';
import { chunksToWords, type WhisperWordChunk } from '@/core/whisper-output';
import { planWindows, wordsInCore } from '@/core/whisper-windows';
import { loadLargeFile } from '@/storage/large-file';
import {
  RUNTIME_FILE,
  type LoadedInfo,
  type WhisperWord,
  type WorkerEvent,
  type WorkerRequest,
} from '@/providers/transcription/protocol';

type WorkerScope = {
  postMessage(message: WorkerEvent): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<WorkerRequest>) => void): void;
};
const scope = self as unknown as WorkerScope;

// La caché de wasm de transformers.js convierte el módulo en una URL `blob:` y lo importa: nuestra CSP no
// permite scripts `blob:`. Se desactiva y se deja la caché HTTP normal (los archivos llevan hash y son inmutables).
env.allowLocalModels = false;
env.useWasmCache = false;
const wasmEnv = env.backends.onnx.wasm;
if (wasmEnv) wasmEnv.wasmPaths = { mjs: ortFactoryUrl };

/** Le da a ONNX Runtime su .wasm (una vez por worker). Se puede cancelar mientras baja. */
async function prepareRuntime(id: number, signal: AbortSignal): Promise<void> {
  if (!wasmEnv || wasmEnv.wasmBinary) return;
  wasmEnv.wasmBinary = await loadLargeFile(ortWasm, {
    signal,
    onProgress: (loaded, total) =>
      post({ type: 'download', id, file: RUNTIME_FILE, loaded, total }),
  });
}

type AsrOutput = { text: string; chunks?: WhisperWordChunk[] };
type AsrCall = (audio: Float32Array, options: Record<string, unknown>) => Promise<AsrOutput>;
/** Lo que se usa del pipeline además de llamarlo: el procesador de audio y el modelo (para detectar el idioma). */
type AsrPipeline = AsrCall & {
  processor(audio: Float32Array): Promise<{ input_features: unknown }>;
  model: {
    generate(options: Record<string, unknown>): Promise<{ tolist(): unknown }>;
    generation_config: { decoder_start_token_id?: number; lang_to_id?: Record<string, number> };
  };
};

type Loaded = { model: WhisperModelId; device: WhisperDevice; asr: AsrPipeline; info: LoadedInfo };
let loaded: Loaded | null = null;
let aborted = false;
/** Corta la descarga de ONNX Runtime. (La del modelo la hace transformers.js, que no admite cancelar.) */
let loading: AbortController | null = null;

class AbortSignalError extends Error {
  constructor() {
    super('Cancelado');
    this.name = 'AbortError';
  }
}

const post = (event: WorkerEvent) => scope.postMessage(event);

// ---------- GPU ----------

type GpuAdapterLike = {
  isFallbackAdapter?: boolean;
  info?: { vendor?: string; architecture?: string; description?: string };
};
type GpuNavigator = { gpu?: { requestAdapter(): Promise<GpuAdapterLike | null> } };

/** ¿Hay una GPU de verdad? `'gpu' in navigator` no basta: puede no haber adaptador (o ser uno por software). */
async function detectGpu(): Promise<{ ok: true; name: string } | { ok: false; reason: string }> {
  const gpu = (navigator as unknown as GpuNavigator).gpu;
  if (!gpu) return { ok: false, reason: 'Este navegador no tiene WebGPU' };
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return { ok: false, reason: 'WebGPU no encontró ninguna GPU' };
    if (adapter.isFallbackAdapter) return { ok: false, reason: 'La única GPU es una de software' };
    const { vendor, architecture, description } = adapter.info ?? {};
    return {
      ok: true,
      name: [vendor, architecture, description].filter(Boolean).join(' ') || 'GPU',
    };
  } catch (error) {
    return { ok: false, reason: `WebGPU falló: ${errorMessage(error)}` };
  }
}

// ---------- Carga ----------

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function createAsr(
  id: number,
  model: WhisperModelId,
  device: WhisperDevice,
): Promise<AsrPipeline> {
  const { repo, revision } = WHISPER_MODELS[model];
  const options = {
    revision,
    device,
    dtype: WHISPER_DTYPES[device],
    progress_callback: (progress: {
      status?: string;
      file?: string;
      loaded?: number;
      total?: number;
    }) => {
      if (progress.status === 'progress' && progress.file && progress.total) {
        post({
          type: 'download',
          id,
          file: progress.file,
          loaded: progress.loaded ?? 0,
          total: progress.total,
        });
      }
    },
  };
  return (await pipeline('automatic-speech-recognition', repo, options)) as unknown as AsrPipeline;
}

async function handleLoad(request: Extract<WorkerRequest, { type: 'load' }>): Promise<void> {
  const started = performance.now();
  if (
    loaded &&
    loaded.model === request.model &&
    (request.device === 'auto' || request.device === loaded.device)
  ) {
    post({ type: 'loaded', id: request.id, ...loaded.info });
    return;
  }
  loaded = null;
  aborted = false;
  loading = new AbortController();
  await prepareRuntime(request.id, loading.signal);

  let device: WhisperDevice = 'wasm';
  let gpuName: string | undefined;
  let fallbackReason: string | undefined;
  if (request.device !== 'wasm') {
    const gpu = await detectGpu();
    if (gpu.ok) {
      device = 'webgpu';
      gpuName = gpu.name;
    } else {
      fallbackReason = gpu.reason;
    }
  }

  let asr: AsrPipeline;
  try {
    asr = await createAsr(request.id, request.model, device);
  } catch (error) {
    if (device !== 'webgpu') throw error;
    fallbackReason = `La GPU no pudo cargar el modelo: ${errorMessage(error)}`;
    device = 'wasm';
    gpuName = undefined;
    asr = await createAsr(request.id, request.model, 'wasm');
  }

  const info: LoadedInfo = {
    device,
    threads: Number(wasmEnv?.numThreads ?? 1),
    isolated: self.crossOriginIsolated === true,
    loadMs: Math.round(performance.now() - started),
    ...(gpuName ? { gpu: gpuName } : {}),
    ...(fallbackReason ? { fallbackReason } : {}),
  };
  loaded = { model: request.model, device, asr, info };
  post({ type: 'loaded', id: request.id, ...info });
}

// ---------- Transcripción ----------

// El audio se trocea AQUÍ en ventanas de 30 s (ver `core/whisper-windows.ts`) y se llama al pipeline una vez por
// ventana, sin que él trocee. Así el progreso es exacto (ventanas hechas / ventanas totales) y se puede cancelar
// entre una ventana y otra. (Si se le pasa audio largo al pipeline, en esta versión cada ventana se decodifica en
// una cantidad variable de pasadas y no hay forma fiable de contar el avance.)
const SAMPLE_RATE = 16000;
/** Por debajo de este volumen RMS (-60 dBFS) una ventana es silencio: no se transcribe (Whisper "inventa" texto). */
const SILENCE_RMS = 0.001;
/** Una ventana más corta que esto no da para reconocer nada fiable. */
const MIN_WINDOW_SECONDS = 1;

function rms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += (samples[i] ?? 0) ** 2;
  return Math.sqrt(sum / samples.length);
}

async function runAsr(
  request: Extract<WorkerRequest, { type: 'transcribe' }>,
  current: Loaded,
): Promise<WhisperWord[]> {
  const windows = planWindows(request.audio.length / SAMPLE_RATE);
  const words: WhisperWord[] = [];
  // `generate` avisa a este objeto de cada token (`put`). Sirve para cancelar sin esperar a que acabe la ventana.
  const streamer = {
    put() {
      if (aborted) throw new AbortSignalError();
    },
    end() {},
  };

  for (const window of windows) {
    if (aborted) throw new AbortSignalError();
    const slice = request.audio.subarray(
      Math.round(window.start * SAMPLE_RATE),
      Math.round(window.end * SAMPLE_RATE),
    );
    const seconds = slice.length / SAMPLE_RATE;
    if (seconds >= MIN_WINDOW_SECONDS && rms(slice) >= SILENCE_RMS) {
      const output = await current.asr(slice, {
        return_timestamps: 'word',
        task: 'transcribe',
        streamer,
        ...(request.language ? { language: request.language } : {}),
      });
      const shifted = chunksToWords(
        output.chunks ?? [],
        seconds,
        WHISPER_MODELS[current.model].timeShiftSeconds,
      ).map((word) => ({
        text: word.text,
        start: word.start + window.start,
        end: word.end + window.start,
      }));
      words.push(...wordsInCore(shifted, window));
    }
    post({ type: 'progress', id: request.id, done: window.index + 1, total: windows.length });
  }
  return words;
}

async function handleTranscribe(
  request: Extract<WorkerRequest, { type: 'transcribe' }>,
): Promise<void> {
  if (!loaded) throw new Error('El modelo no está cargado');
  aborted = false;
  const started = performance.now();
  let words: WhisperWord[];
  try {
    words = await runAsr(request, loaded);
  } catch (error) {
    if (aborted || loaded.device !== 'webgpu') throw error;
    // La GPU cargó el modelo pero falló al usarlo (controlador, memoria...): se reintenta una vez en la CPU.
    const model = loaded.model;
    loaded = null;
    const asr = await createAsr(request.id, model, 'wasm');
    const info: LoadedInfo = {
      device: 'wasm',
      threads: Number(wasmEnv?.numThreads ?? 1),
      isolated: self.crossOriginIsolated === true,
      loadMs: 0,
      fallbackReason: `La GPU falló al transcribir: ${errorMessage(error)}`,
    };
    loaded = { model, device: 'wasm', asr, info };
    post({ type: 'loaded', id: request.id, ...info });
    words = await runAsr(request, loaded);
  }
  post({ type: 'result', id: request.id, words, ms: Math.round(performance.now() - started) });
}

// ---------- Idioma ----------

/** Código de idioma ("es") de un token como "<|es|>", o null si no es de idioma. */
const languageOfToken = (token: string) => /^<\|([a-z]{2,3})\|>$/.exec(token)?.[1] ?? null;

/**
 * Le pregunta al modelo en qué idioma habla el audio: un solo paso del decodificador, sin idioma forzado, y se mira
 * qué token elige (Whisper se entrenó para que el primero sea el del idioma). Cuesta ~1 s en la CPU.
 */
async function handleDetectLanguage(
  request: Extract<WorkerRequest, { type: 'detectLanguage' }>,
): Promise<void> {
  if (!loaded) throw new Error('El modelo no está cargado');
  const pipe = loaded.asr;
  const start = pipe.model.generation_config.decoder_start_token_id;
  const languages = pipe.model.generation_config.lang_to_id;
  let language: string | null = null;
  if (start !== undefined && languages) {
    const features = await pipe.processor(request.audio.subarray(0, SAMPLE_RATE * 30));
    const output = await pipe.model.generate({
      inputs: features.input_features,
      decoder_input_ids: [start],
      max_new_tokens: 1,
      return_timestamps: false,
    });
    const chosen = Number((output.tolist() as (bigint | number)[][])[0]?.at(-1));
    const token = Object.entries(languages).find(([, id]) => id === chosen)?.[0];
    language = token ? languageOfToken(token) : null;
  }
  post({ type: 'language', id: request.id, language });
}

// ---------- Mensajes ----------

// Las peticiones se atienden de una en una; `abort` es la única que se atiende mientras otra corre.
let queue: Promise<void> = Promise.resolve();

scope.addEventListener('message', (event) => {
  const request = event.data;
  if (request.type === 'abort') {
    aborted = true;
    loading?.abort();
    return;
  }
  queue = queue.then(async () => {
    try {
      if (request.type === 'load') await handleLoad(request);
      else if (request.type === 'detectLanguage') await handleDetectLanguage(request);
      else await handleTranscribe(request);
    } catch (error) {
      post({
        type: 'error',
        id: request.id,
        message: errorMessage(error),
        aborted: aborted || (error instanceof Error && error.name === 'AbortError'),
      });
    }
  });
});
