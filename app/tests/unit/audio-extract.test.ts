import { describe, expect, it } from 'vitest';
import { AudioReadError } from '../../src/audio/errors';
import { openMedia } from '../../src/audio/extract';
import type { AudioBlock } from '../../src/core/audio-blocks';

// Estas pruebas leen WAV de verdad (PCM de 16 bits) con mediabunny. El PCM no necesita WebCodecs, así que corre
// en Node; los códecs con pérdida (AAC, MP3) solo se pueden decodificar en un navegador: los cubre la prueba e2e.

type Tone = { from: number; to: number; frequency: number; amplitude: number };

/** Un WAV de 16 bits con tonos en cada canal (`tones[canal]`) y silencio donde no hay ninguno. */
function makeWav(sampleRate: number, seconds: number, tones: Tone[][]): Blob {
  const channels = tones.length;
  const frames = Math.round(sampleRate * seconds);
  const data = new Int16Array(frames * channels);
  for (let frame = 0; frame < frames; frame += 1) {
    const t = frame / sampleRate;
    tones.forEach((channelTones, channel) => {
      let value = 0;
      for (const tone of channelTones) {
        if (t >= tone.from && t < tone.to) {
          value += tone.amplitude * Math.sin(2 * Math.PI * tone.frequency * t);
        }
      }
      data[frame * channels + channel] = Math.round(value * 32767);
    });
  }
  const header = new DataView(new ArrayBuffer(44));
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) header.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  header.setUint32(4, 36 + data.byteLength, true);
  text(8, 'WAVEfmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, channels, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * channels * 2, true);
  header.setUint16(32, channels * 2, true);
  header.setUint16(34, 16, true);
  text(36, 'data');
  header.setUint32(40, data.byteLength, true);
  return new Blob([header.buffer, data.buffer]);
}

const block = (start: number, end: number, coreStart = start, coreEnd = end): AudioBlock => ({
  index: 0,
  start,
  end,
  coreStart,
  coreEnd,
});

const rms = (data: Float32Array, from = 0, to = data.length) => {
  let sum = 0;
  for (let i = from; i < to; i += 1) sum += (data[i] ?? 0) ** 2;
  return Math.sqrt(sum / (to - from));
};

describe('openMedia', () => {
  it('lee la duración, la frecuencia y los canales del archivo', async () => {
    const wav = makeWav(44100, 12, [[], []]);
    const media = await openMedia(wav);
    try {
      expect(media.info.duration).toBeCloseTo(12, 1);
      expect(media.info.sampleRate).toBe(44100);
      expect(media.info.channels).toBe(2);
    } finally {
      media.close();
    }
  });

  it('entrega audio mono a 16 kHz del tramo pedido, con el volumen correcto (estéreo promediado)', async () => {
    // 440 Hz de amplitud 0,5 solo en el canal izquierdo: al promediar con el derecho (silencio) queda de 0,25.
    const wav = makeWav(44100, 12, [[{ from: 0, to: 12, frequency: 440, amplitude: 0.5 }], []]);
    const media = await openMedia(wav);
    try {
      const { pcm } = await media.readBlock(block(0, 12));
      expect(pcm.length).toBe(12 * 16000);
      expect(rms(pcm, 8000, pcm.length - 8000)).toBeCloseTo(0.25 / Math.SQRT2, 2);
    } finally {
      media.close();
    }
  });

  it('coloca el audio por su tiempo: un silencio al principio sigue siendo silencio y el tono empieza en su segundo', async () => {
    const wav = makeWav(48000, 10, [[{ from: 4, to: 10, frequency: 600, amplitude: 0.5 }]]);
    const media = await openMedia(wav);
    try {
      const { pcm, energy } = await media.readBlock(block(0, 10));
      expect(rms(pcm, 0, 3.5 * 16000)).toBeLessThan(0.001);
      expect(rms(pcm, 4.5 * 16000, 9.5 * 16000)).toBeGreaterThan(0.3);
      // Energía cada 0,1 s: 100 valores, silencio los primeros 40 y tono desde el 41.
      expect(energy).toHaveLength(100);
      expect(energy[10]).toBe(-100);
      expect(energy[60]).toBeGreaterThan(-15);
    } finally {
      media.close();
    }
  });

  it('un bloque con margen: lee del archivo solo ese tramo y mide la energía solo del núcleo', async () => {
    // Tono desde el segundo 6. El bloque lee 5-10 s pero su núcleo es 6-9 s.
    const wav = makeWav(48000, 12, [[{ from: 6, to: 12, frequency: 500, amplitude: 0.5 }]]);
    const media = await openMedia(wav);
    try {
      const { pcm, energy } = await media.readBlock(block(5, 10, 6, 9));
      expect(pcm.length).toBe(5 * 16000);
      expect(rms(pcm, 0, 0.8 * 16000)).toBeLessThan(0.001); // el segundo 5 es silencio
      expect(rms(pcm, 1.3 * 16000, 4.5 * 16000)).toBeGreaterThan(0.3);
      expect(energy).toHaveLength(30); // 3 s de núcleo, a 10 valores por segundo
      expect(energy[0]).toBeGreaterThan(-15); // el núcleo ya empieza dentro del tono
    } finally {
      media.close();
    }
  });

  it('se puede leer un bloque tras otro y volver atrás con el mismo archivo abierto', async () => {
    const wav = makeWav(16000, 20, [[{ from: 0, to: 20, frequency: 300, amplitude: 0.4 }]]);
    const media = await openMedia(wav);
    try {
      const first = await media.readBlock(block(0, 10));
      const second = await media.readBlock(block(10, 20));
      const again = await media.readBlock(block(0, 10));
      expect(second.pcm.length).toBe(first.pcm.length);
      expect(Array.from(again.pcm.subarray(0, 50))).toEqual(Array.from(first.pcm.subarray(0, 50)));
    } finally {
      media.close();
    }
  });

  it('una lectura cancelada falla con AbortError y no deja el archivo inutilizable', async () => {
    const wav = makeWav(16000, 20, [[{ from: 0, to: 20, frequency: 300, amplitude: 0.4 }]]);
    const media = await openMedia(wav);
    try {
      const controller = new AbortController();
      controller.abort();
      await expect(media.readBlock(block(0, 10), controller.signal)).rejects.toMatchObject({
        name: 'AbortError',
      });
      const { pcm } = await media.readBlock(block(0, 10));
      expect(pcm.length).toBe(10 * 16000);
    } finally {
      media.close();
    }
  });

  it('un archivo que no es audio ni video falla con el motivo "unreadable"', async () => {
    const garbage = new Blob([new Uint8Array(2000).map((_, i) => (i * 37) % 251)]);
    await expect(openMedia(garbage)).rejects.toMatchObject({
      name: 'AudioReadError',
      reason: 'unreadable',
    });
    await expect(openMedia(garbage)).rejects.toBeInstanceOf(AudioReadError);
  });
});
