// WAV mono de 16 bits: el formato sin pérdida más simple que aceptan las APIs de transcripción.

import { floatToInt16 } from './pcm';

const HEADER_BYTES = 44;

export function encodeWav(audio: Float32Array, sampleRate = 16000): ArrayBuffer {
  const pcm = floatToInt16(audio);
  const buffer = new ArrayBuffer(HEADER_BYTES + pcm.length * 2);
  const view = new DataView(buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length * 2, true);
  ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); // largo del bloque "fmt "
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // un canal
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // bytes por segundo
  view.setUint16(32, 2, true); // bytes por muestra
  view.setUint16(34, 16, true); // bits por muestra
  ascii(36, 'data');
  view.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i += 1) view.setInt16(HEADER_BYTES + i * 2, pcm[i] ?? 0, true);
  return buffer;
}
