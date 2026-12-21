import { describe, expect, it } from 'vitest';
import { chunksToWords, type WhisperWordChunk } from '@/core/whisper-output';

const chunk = (text: string, start: number, end: number | null): WhisperWordChunk => ({
  text,
  timestamp: [start, end],
});

describe('chunksToWords', () => {
  it('convierte palabras con tiempo y quita los espacios de los bordes', () => {
    const words = chunksToWords([chunk(' Hola', 0.2, 0.6), chunk(' mundo.', 0.7, 1.2)], 10);
    expect(words).toEqual([
      { text: 'Hola', start: 0.2, end: 0.6 },
      { text: 'mundo.', start: 0.7, end: 1.2 },
    ]);
  });

  it('ignora los fragmentos vacíos o sin inicio válido', () => {
    const words = chunksToWords(
      [chunk('  ', 0, 1), chunk(' a', Number.NaN, 1), chunk(' b', 1, 2)],
      10,
    );
    expect(words.map((w) => w.text)).toEqual(['b']);
  });

  it('un signo suelto se pega a la palabra anterior sin crear una palabra nueva', () => {
    const words = chunksToWords(
      [chunk(' Hola', 0, 0.5), chunk(',', 0.5, 0.5), chunk(' qué', 0.6, 0.9)],
      10,
    );
    expect(words.map((w) => w.text)).toEqual(['Hola,', 'qué']);
  });

  it('si falta el fin, usa el inicio de la siguiente palabra (o 0,4 s si es la última)', () => {
    const words = chunksToWords([chunk(' uno', 1, null), chunk(' dos', 1.5, null)], 10);
    expect(words[0]).toMatchObject({ start: 1, end: 1.5 });
    expect(words[1]).toMatchObject({ start: 1.5, end: 1.9 });
  });

  it('ninguna palabra dura cero: el mínimo es de 50 ms', () => {
    const [word] = chunksToWords([chunk(' ya', 3, 3)], 10);
    expect(word?.end).toBeCloseTo(3.05, 5);
  });

  it('las palabras no se montan: una que acaba después de que empiece la siguiente se recorta', () => {
    const words = chunksToWords([chunk(' a', 1, 2.5), chunk(' b', 2, 3)], 10);
    expect(words[0]?.end).toBe(2);
    expect(words[1]?.start).toBe(2);
  });

  it('los inicios nunca retroceden', () => {
    const words = chunksToWords([chunk(' a', 5, 5.4), chunk(' b', 4.9, 5.2)], 10);
    expect(words[1]?.start).toBeGreaterThanOrEqual(words[0]?.start ?? 0);
  });

  it('no se sale de la duración del audio', () => {
    const words = chunksToWords([chunk(' fin', 9.8, 11)], 10);
    expect(words[0]?.end).toBeLessThanOrEqual(10);
  });

  it('redondea al milisegundo', () => {
    const [word] = chunksToWords([chunk(' x', 1.23456, 1.98765)], 10);
    expect(word).toEqual({ text: 'x', start: 1.235, end: 1.988 });
  });

  it('una lista vacía da una lista vacía', () => {
    expect(chunksToWords([], 10)).toEqual([]);
  });
});

describe('chunksToWords: corrección del retraso del modelo', () => {
  it('adelanta el inicio y el fin de cada palabra por igual', () => {
    const words = chunksToWords([chunk(' hola', 1, 1.5), chunk(' mundo', 2, 2.4)], 10, 0.2);
    expect(words).toEqual([
      { text: 'hola', start: 0.8, end: 1.3 },
      { text: 'mundo', start: 1.8, end: 2.2 },
    ]);
  });

  it('nunca da tiempos negativos ni una palabra de duración cero al principio del audio', () => {
    const [word] = chunksToWords([chunk(' ya', 0.1, 0.3)], 10, 0.32);
    expect(word?.start).toBe(0);
    expect(word?.end).toBeGreaterThanOrEqual(0.05);
  });

  it('un fin desconocido se sigue deduciendo de la palabra siguiente, ya corregida', () => {
    const words = chunksToWords([chunk(' uno', 1, null), chunk(' dos', 1.5, 1.9)], 10, 0.2);
    expect(words[0]).toMatchObject({ start: 0.8, end: 1.3 });
  });

  it('sin corrección (0) no cambia nada', () => {
    const words = chunksToWords([chunk(' a', 1, 1.5)], 10, 0);
    expect(words[0]).toEqual({ text: 'a', start: 1, end: 1.5 });
  });
});
