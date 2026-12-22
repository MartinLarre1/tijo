// Contrato de un motor de transcripción: `LocalWhisper` (en el navegador) o `RemoteWhisper` (Groq u OpenAI, con la
// clave de la persona).

import type { LoadedInfo } from './protocol';

/** Una palabra con tiempos en segundos DESDE EL INICIO del audio que se entregó al motor. */
export type RawWord = { text: string; start: number; end: number };

/** Cómo quedó listo el motor: el modelo cargado en este equipo, o el servicio al que se envía el audio. */
export type ReadyInfo = LoadedInfo | { device: 'remote'; service: string };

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
  prepare(options?: PrepareOptions): Promise<ReadyInfo>;
  transcribe(audio: Float32Array, options: TranscribeOptions): Promise<RawWord[]>;
  /**
   * Idioma (código) en el que se habla un fragmento de voz de hasta 30 s, o null si no se pudo saber. Sin esto, con
   * "autodetectar" se usa el idioma de la interfaz.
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
