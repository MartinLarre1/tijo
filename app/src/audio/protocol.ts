// Mensajes entre la página y el worker que lee el audio. Un solo archivo para los dos lados.

import type { AudioBlock } from '@/core/audio-blocks';
import type { AudioFailure } from './errors';

/** Lo que se sabe del archivo una vez abierto (duración del audio, códec, tamaño de imagen...). */
export type MediaInfo = {
  /** Duración del audio, en segundos. */
  duration: number;
  audioCodec: string | null;
  sampleRate: number;
  channels: number;
  width?: number;
  height?: number;
  fps?: number;
};

export type AudioRequest =
  | { type: 'open'; id: number; file: Blob }
  | { type: 'readBlock'; id: number; block: AudioBlock }
  /** Cancela la lectura de un bloque en curso. */
  | { type: 'cancel'; id: number }
  | { type: 'close' };

export type AudioEvent =
  | { type: 'opened'; id: number; info: MediaInfo }
  | { type: 'block'; id: number; pcm: Float32Array; energy: Float32Array }
  | { type: 'error'; id: number; reason: AudioFailure | 'other'; detail: string; aborted: boolean };
