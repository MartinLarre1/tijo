import { describe, expect, it } from 'vitest';
import { floatToInt16, int16ToFloat, mixToMono } from '@/core/pcm';

describe('floatToInt16 / int16ToFloat', () => {
  it('ida y vuelta pierde como mucho un escalón y medio de 16 bits (inaudible)', () => {
    // Se codifica con 32767 y se decodifica con 32768 (la convención habitual): medio escalón de redondeo
    // más hasta un escalón por esa diferencia de escala.
    const input = Float32Array.from({ length: 2000 }, (_, i) => Math.sin(i / 7) * 0.9);
    const back = int16ToFloat(floatToInt16(input));
    for (let i = 0; i < input.length; i += 1) {
      expect(Math.abs((back[i] ?? 0) - (input[i] ?? 0))).toBeLessThanOrEqual(1.5 / 32768);
    }
  });

  it('recorta lo que se pasa de -1 y 1 en lugar de dar la vuelta', () => {
    const out = floatToInt16(Float32Array.from([2, -2, 1, -1, 0]));
    expect(Array.from(out)).toEqual([32767, -32768, 32767, -32768, 0]);
  });

  it('el silencio es cero y el tamaño se conserva', () => {
    expect(Array.from(int16ToFloat(Int16Array.from([0, 0])))).toEqual([0, 0]);
    expect(floatToInt16(new Float32Array(5)).length).toBe(5);
  });
});

describe('mixToMono', () => {
  it('promedia los canales', () => {
    const mono = mixToMono([Float32Array.from([1, 0, -1]), Float32Array.from([0, 1, -1])]);
    expect(Array.from(mono)).toEqual([0.5, 0.5, -1]);
  });

  it('con un solo canal lo devuelve tal cual, y sin canales da un arreglo vacío', () => {
    const channel = Float32Array.from([0.1, 0.2]);
    expect(mixToMono([channel])).toBe(channel);
    expect(mixToMono([]).length).toBe(0);
  });
});
