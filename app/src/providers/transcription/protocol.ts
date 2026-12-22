// Mensajes entre la página y el worker de Whisper. Un solo archivo para los dos lados, así no se desfasan.

import type { WhisperDevice, WhisperModelId } from './models';

/** Una palabra ya limpia: tiempos en segundos DESDE EL INICIO del audio recibido. */
export type WhisperWord = { text: string; start: number; end: number };

export type WorkerRequest =
  | {
      type: 'load';
      id: number;
      model: WhisperModelId;
      /** 'auto': WebGPU si hay una GPU de verdad, y si no, CPU. */
      device: WhisperDevice | 'auto';
    }
  | {
      type: 'transcribe';
      id: number;
      audio: Float32Array;
      /**
       * Código de idioma ("es"). Con null, transformers.js asume INGLÉS (no detecta el idioma): hay que
       * detectarlo antes con `detectLanguage`.
       */
      language: string | null;
    }
  /**
   * Detecta el idioma de un fragmento de voz (hasta 30 s). transformers.js NO lo hace solo: sin idioma fuerza
   * inglés, y con voz en español el texto sale como galimatías. Se le pregunta al propio modelo.
   */
  | { type: 'detectLanguage'; id: number; audio: Float32Array }
  /** Pide parar lo que esté corriendo, lo antes posible (entre un token y el siguiente). */
  | { type: 'abort' };

export type LoadedInfo = {
  device: WhisperDevice;
  /** Hilos que usa ONNX Runtime en la CPU (1 si la página no está aislada entre orígenes). */
  threads: number;
  isolated: boolean;
  /** Qué adaptador de GPU se usó, si se usó. */
  gpu?: string;
  loadMs: number;
  /** Si pidió GPU y falló, por qué se usó la CPU. */
  fallbackReason?: string;
};

/** Nombre con el que se informa la descarga de ONNX Runtime, que no es parte del modelo. */
export const RUNTIME_FILE = 'onnxruntime';

export type WorkerEvent =
  /** Progreso de descarga de un archivo del modelo, o de ONNX Runtime (bytes). */
  | { type: 'download'; id: number; file: string; loaded: number; total: number }
  | ({ type: 'loaded'; id: number } & LoadedInfo)
  /** Terminó una ventana de 30 s del audio (`done` de `total`). */
  | { type: 'progress'; id: number; done: number; total: number }
  | { type: 'result'; id: number; words: WhisperWord[]; ms: number }
  /** Idioma detectado (código, por ejemplo "es") o null si el modelo no eligió ninguno. */
  | { type: 'language'; id: number; language: string | null }
  | { type: 'error'; id: number; message: string; aborted: boolean };
