import { describe, expect, it } from 'vitest';
import { resample } from '@/core/resample';

function sine(frequency: number, rate: number, seconds: number, amplitude = 0.5): Float32Array {
  const out = new Float32Array(Math.round(rate * seconds));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / rate);
  }
  return out;
}

const rms = (data: Float32Array, from = 0, to = data.length) => {
  let sum = 0;
  for (let i = from; i < to; i += 1) sum += (data[i] ?? 0) ** 2;
  return Math.sqrt(sum / (to - from));
};

/** Cruces por cero hacia arriba por segundo: estima la frecuencia de un tono. */
function risingCrossings(data: Float32Array, rate: number, from: number, to: number): number {
  let count = 0;
  for (let i = Math.max(1, from); i < to; i += 1) {
    if ((data[i - 1] ?? 0) < 0 && (data[i] ?? 0) >= 0) count += 1;
  }
  return count / ((to - from) / rate);
}

describe('resample', () => {
  it('con la misma frecuencia devuelve una copia, no el mismo arreglo', () => {
    const input = Float32Array.from([0.1, -0.2, 0.3]);
    const out = resample(input, 16000, 16000);
    expect(Array.from(out)).toEqual(Array.from(input));
    expect(out).not.toBe(input);
  });

  it('la longitud sale proporcional a las frecuencias (48000 -> 16000 y 44100 -> 16000)', () => {
    expect(resample(new Float32Array(48000), 48000, 16000).length).toBe(16000);
    expect(resample(new Float32Array(44100), 44100, 16000).length).toBe(16000);
    expect(resample(new Float32Array(22050), 22050, 16000).length).toBe(16000);
    expect(resample(new Float32Array(1000), 8000, 16000).length).toBe(2000);
  });

  it('un arreglo vacío da un arreglo vacío, y frecuencias no válidas fallan', () => {
    expect(resample(new Float32Array(0), 48000, 16000).length).toBe(0);
    expect(() => resample(new Float32Array(10), 0, 16000)).toThrow(RangeError);
    expect(() => resample(new Float32Array(10), 48000, -1)).toThrow(RangeError);
  });

  it.each([48000, 44100, 22050, 32000])(
    'conserva un tono de 1 kHz: misma frecuencia y mismo volumen (desde %i Hz)',
    (inRate) => {
      const input = sine(1000, inRate, 2);
      const out = resample(input, inRate, 16000);
      // Se mira el medio, lejos de los bordes (donde el filtro aún no tiene muestras a ambos lados).
      const from = 4000;
      const to = out.length - 4000;
      expect(rms(out, from, to)).toBeCloseTo(0.5 / Math.SQRT2, 2);
      expect(risingCrossings(out, 16000, from, to)).toBeCloseTo(1000, -1);
    },
  );

  it('conserva un tono de 3 kHz (dentro de la banda de la voz)', () => {
    const out = resample(sine(3000, 48000, 2), 48000, 16000);
    expect(rms(out, 4000, out.length - 4000)).toBeCloseTo(0.5 / Math.SQRT2, 2);
  });

  it('elimina lo que queda por encima de la nueva frecuencia de Nyquist (12 kHz no se pliega a 4 kHz)', () => {
    const input = sine(12000, 48000, 2);
    const out = resample(input, 48000, 16000);
    const attenuation = 20 * Math.log10(rms(out, 4000, out.length - 4000) / rms(input));
    expect(attenuation).toBeLessThan(-40);
  });

  it('una señal constante pasa igual (el filtro está normalizado)', () => {
    const out = resample(new Float32Array(48000).fill(0.5), 48000, 16000);
    expect(out[8000]).toBeCloseTo(0.5, 4);
    const outOdd = resample(new Float32Array(44100).fill(-0.25), 44100, 16000);
    expect(outOdd[8000]).toBeCloseTo(-0.25, 4);
  });

  it('subir la frecuencia (8000 -> 16000) conserva el tono', () => {
    const out = resample(sine(500, 8000, 2), 8000, 16000);
    expect(rms(out, 4000, out.length - 4000)).toBeCloseTo(0.5 / Math.SQRT2, 2);
    expect(risingCrossings(out, 16000, 4000, out.length - 4000)).toBeCloseTo(500, -1);
  });

  it('no modifica la entrada', () => {
    const input = sine(440, 48000, 0.5);
    const copy = input.slice();
    resample(input, 48000, 16000);
    expect(Array.from(input)).toEqual(Array.from(copy));
  });
});
