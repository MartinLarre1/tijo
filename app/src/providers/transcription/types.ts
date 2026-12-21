// Contrato de un motor de transcripción. Hoy solo existe `LocalWhisper`; Groq y OpenAI serán
// otro archivo que cumpla esto, sin tocar el resto (Fase 7).

import type { LoadedInfo } from './protocol';

/** Una palabra con tiempos en segundos DESDE EL INICIO del audio que se entregó al motor. */
export type RawWord = { text: string; start: number; end: number };

export type DownloadProgress = {
  loadedBytes: number;
  /** Lo que se espera descargar (aproximado hasta que el servidor confirma cada archivo). */
  totalBytes: number;
  fraction: number;
};

export type PrepareOptions = {
  signal?: AbortSignal;
  onDownload?: (progress: DownloadProgress) => void;
};

export type TranscribeOptions = {
  /** Código de idioma ("es"). Con null el motor local asume inglés: detéctalo antes (`detectLanguage`). */
  language: string | null;
  signal?: AbortSignal;
  /** 0 a 1 dentro de este audio. */
  onProgress?: (fraction: number) => void;
};

export interface TranscriptionProvider {
  /** Se guarda en `Transcript.provider`, por ejemplo "local-whisper-base". */
  readonly id: string;
  /** Carga el modelo (y lo descarga la primera vez). Hay que llamarlo antes de `transcribe`. */
  prepare(options?: PrepareOptions): Promise<LoadedInfo>;
  transcribe(audio: Float32Array, options: TranscribeOptions): Promise<RawWord[]>;
  /**
   * Idioma (código) en el que se habla un fragmento de voz de hasta 30 s, o null si no se pudo saber. Opcional: un
   * motor remoto (Groq, OpenAI) lo detecta él solo al transcribir.
   */
  detectLanguage?(audio: Float32Array, options?: { signal?: AbortSignal }): Promise<string | null>;
  /** Libera el modelo y el worker. */
  dispose(): void;
}

/** El trabajo se canceló (por la persona, o al salir de la pantalla). */
export class AbortedError extends Error {
  constructor(message = 'Cancelado') {
    super(message);
    this.name = 'AbortError';
  }
}
