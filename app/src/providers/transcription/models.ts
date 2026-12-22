// Los modelos de Whisper que Tijo sabe usar en el navegador, y de dónde salen. Para actualizar un modelo se
// cambia SOLO este archivo ("lista configurable, fácil de actualizar").
//
// Son las versiones "_timestamped" de onnx-community: traen las salidas extra que hacen falta para saber en qué
// segundo cae CADA palabra (las versiones normales solo dan tiempos por frase). Se fija la revisión (el commit) de
// cada repositorio para que un cambio en Hugging Face no rompa Tijo sin avisar: verificado el 2026-12-21.

import type { TranscriptionEngine } from '@/core/types';

export const WHISPER_MODEL_IDS = ['tiny', 'base'] as const;
export type WhisperModelId = (typeof WHISPER_MODEL_IDS)[number];
export type WhisperDevice = 'webgpu' | 'wasm';

/** Dónde guarda transformers.js los archivos de los modelos (Cache Storage del navegador). */
export const WHISPER_CACHE_NAME = 'transformers-cache';

/** Tipo de número con el que se carga cada parte del modelo (menos bits = menos descarga y más velocidad). */
export type DtypeName = 'fp32' | 'fp16' | 'q8' | 'q4' | 'q4f16' | 'int8' | 'uint8' | 'bnb4';
export type WhisperDtype = DtypeName | Record<string, DtypeName>;

export type WhisperModel = {
  repo: string;
  /** Commit de Hugging Face (fijo). */
  revision: string;
  /** Descarga aproximada (bytes) según el dispositivo, para avisar antes de bajar el modelo. */
  downloadBytes: Record<WhisperDevice, number>;
  /**
   * Segundos que este modelo marca de MÁS el inicio de cada palabra (llegan tarde respecto a cuando suenan).
   * Medido el 2026-12-21 con voz sintética de Windows (Sabina y Helena) en 60 s y 5 min, comparando con el
   * instante real en que empieza cada palabra: base +0,165 a +0,175 s; tiny +0,315 a +0,335 s, igual en CPU y GPU.
   * Con una voz humana puede variar: es una corrección calibrada con una sola fuente de audio (ver PROGRESS.md).
   */
  timeShiftSeconds: number;
};

const MB = 1_000_000;

export const WHISPER_MODELS: Record<WhisperModelId, WhisperModel> = {
  tiny: {
    repo: 'onnx-community/whisper-tiny_timestamped',
    revision: '517244293732ee2d58139af5814231b7e6830a0d',
    // CPU: codificador 10,1 MB + decodificador 30,7 MB (ambos en 8 bits) + tokenizador ~4,5 MB.
    // GPU: codificador 32,9 MB (fp32) + decodificador 86,8 MB (4 bits) + tokenizador ~4,5 MB.
    downloadBytes: { wasm: 46 * MB, webgpu: 124 * MB },
    timeShiftSeconds: 0.32,
  },
  base: {
    repo: 'onnx-community/whisper-base_timestamped',
    revision: '608c49e61301901684bc36cac8f74b95ff6b5a8e',
    downloadBytes: { wasm: 82 * MB, webgpu: 211 * MB },
    timeShiftSeconds: 0.17,
  },
};

/** ONNX Runtime, el motor que ejecuta el modelo: también se descarga la primera vez (unos 7 MB, comprimido). */
const RUNTIME_BYTES = 27 * MB;

/** Lo que se avisa antes de la primera transcripción: modelo y motor, igual que la barra de descarga. */
export function firstDownloadBytes(model: WhisperModelId): number {
  return WHISPER_MODELS[model].downloadBytes.wasm + RUNTIME_BYTES;
}

/** Con qué números se carga el modelo en cada dispositivo (ver DECISIONS.md, Fase 4). */
export const WHISPER_DTYPES: Record<WhisperDevice, WhisperDtype> = {
  wasm: 'q8',
  webgpu: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
};

/** Qué modelo local corresponde a un motor de transcripción de los ajustes (null = no es local). */
export function modelForEngine(engine: TranscriptionEngine): WhisperModelId | null {
  if (engine === 'local-tiny') return 'tiny';
  if (engine === 'local-base') return 'base';
  return null;
}
