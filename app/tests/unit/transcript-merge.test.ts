import { describe, expect, it } from 'vitest';
import {
  buildTranscript,
  cleanWords,
  mergeBlocks,
  type BlockWords,
  type TimedWord,
} from '@/core/transcript-merge';

const w = (text: string, start: number, end = start + 0.3): TimedWord => ({ text, start, end });

describe('mergeBlocks', () => {
  it('conserva solo las palabras del núcleo de cada bloque y descarta el solape', () => {
    const blocks: BlockWords[] = [
      // Bloque 0: núcleo 0-300, leyó hasta 301. Su "ya" en 300,4 es del solape.
      {
        coreStart: 0,
        coreEnd: 300,
        isLast: false,
        words: [w('hola', 1), w('mundo', 299.6), w('ya', 300.4)],
      },
      // Bloque 1: núcleo 300-600, leyó desde 299. Su "mundo" en 299,6 es del solape.
      {
        coreStart: 300,
        coreEnd: 600,
        isLast: true,
        words: [w('mundo', 299.6), w('ya', 300.4), w('listo', 301)],
      },
    ];
    expect(mergeBlocks(blocks).map((word) => word.text)).toEqual(['hola', 'mundo', 'ya', 'listo']);
  });

  it('una palabra justo en el corte se queda con un solo bloque, no con los dos', () => {
    const cut = w('corte', 299.9, 300.3); // el medio cae en 300,1: del bloque 1
    const blocks: BlockWords[] = [
      { coreStart: 0, coreEnd: 300, isLast: false, words: [cut] },
      { coreStart: 300, coreEnd: 600, isLast: true, words: [cut] },
    ];
    expect(mergeBlocks(blocks)).toHaveLength(1);
  });

  it('quita la copia cuando los dos bloques la ven de lados distintos del corte (tiempos que difieren unas décimas)', () => {
    const blocks: BlockWords[] = [
      { coreStart: 0, coreEnd: 300, isLast: false, words: [w('importante', 299.7, 299.99)] }, // medio 299,845
      { coreStart: 300, coreEnd: 600, isLast: true, words: [w('Importante,', 300.0, 300.4)] }, // medio 300,2
    ];
    const merged = mergeBlocks(blocks);
    expect(merged.map((word) => word.text)).toEqual(['importante']);
    expect(merged[0]?.end).toBeCloseTo(300.4, 5);
  });

  it('no confunde dos palabras iguales que de verdad se dicen seguidas (muy separadas en el tiempo)', () => {
    const blocks: BlockWords[] = [
      { coreStart: 0, coreEnd: 600, isLast: true, words: [w('no', 10), w('no', 11.5)] },
    ];
    expect(mergeBlocks(blocks)).toHaveLength(2);
  });

  it('los bloques se unen en orden aunque lleguen desordenados', () => {
    const blocks: BlockWords[] = [
      { coreStart: 300, coreEnd: 600, isLast: true, words: [w('dos', 310)] },
      { coreStart: 0, coreEnd: 300, isLast: false, words: [w('uno', 10)] },
    ];
    expect(mergeBlocks(blocks).map((word) => word.text)).toEqual(['uno', 'dos']);
  });

  it('las palabras no se montan entre sí', () => {
    const merged = mergeBlocks([
      { coreStart: 0, coreEnd: 100, isLast: true, words: [w('a', 1, 2.5), w('b', 2, 3)] },
    ]);
    expect(merged[0]?.end).toBe(2);
  });

  it('sin bloques no hay palabras', () => {
    expect(mergeBlocks([])).toEqual([]);
  });
});

describe('cleanWords', () => {
  it('quita las marcas de sonido y los espacios de más', () => {
    const cleaned = cleanWords([
      w('[Música]', 0),
      w('Hola', 1),
      w('(aplausos)', 2),
      w('♪', 3),
      w('  qué   tal ', 4),
    ]);
    expect(cleaned.map((word) => word.text)).toEqual(['Hola', 'qué tal']);
  });

  it('quita los créditos que Whisper inventa en los silencios', () => {
    const cleaned = cleanWords([
      w('Subtítulos', 0),
      w('realizados por la comunidad de Amara.org', 1),
      w('Hola', 5),
    ]);
    expect(cleaned.map((word) => word.text)).toEqual(['Subtítulos', 'Hola']);
  });

  it('NO borra frases que sí se dicen de verdad ("gracias por ver el video")', () => {
    const words = ['gracias', 'por', 'ver', 'el', 'video'].map((text, i) => w(text, i));
    expect(cleanWords(words)).toHaveLength(5);
  });

  it('colapsa un bucle del modelo (la misma palabra 30 veces) en una sola', () => {
    const loop = Array.from({ length: 30 }, (_, i) => w('gracias', 10 + i * 0.4, 10.3 + i * 0.4));
    const cleaned = cleanWords([w('antes', 5), ...loop, w('después', 40)]);
    expect(cleaned.map((word) => word.text)).toEqual(['antes', 'gracias', 'después']);
    expect(cleaned[1]?.start).toBe(10);
    expect(cleaned[1]?.end).toBeCloseTo(10.3 + 29 * 0.4, 5);
  });

  it('no toca repeticiones normales (hasta 5 veces seguidas)', () => {
    const words = Array.from({ length: 5 }, (_, i) => w('no', i));
    expect(cleanWords(words)).toHaveLength(5);
  });

  it('no cambia los tiempos de lo que conserva', () => {
    const [kept] = cleanWords([w('Hola', 1.234, 1.567)]);
    expect(kept).toEqual({ text: 'Hola', start: 1.234, end: 1.567 });
  });
});

describe('buildTranscript', () => {
  const base = {
    language: 'es',
    duration: 60,
    provider: 'local-whisper-base',
    createdAt: '2026-12-21T00:00:00.000Z',
  };

  it('corta las frases en el punto', () => {
    const words = [w('Hola.', 0), w('Qué', 0.4), w('tal?', 0.8), w('bien', 1.2)];
    const transcript = buildTranscript({ ...base, words });
    expect(transcript.segments.map((s) => s.text)).toEqual(['Hola.', 'Qué tal?', 'bien']);
  });

  it('corta también en una pausa larga aunque no haya punto', () => {
    const words = [w('uno', 0), w('dos', 0.4), w('tres', 3)];
    expect(buildTranscript({ ...base, words }).segments.map((s) => s.text)).toEqual([
      'uno dos',
      'tres',
    ]);
  });

  it('una frase muy larga se parte para no hacer un segmento enorme', () => {
    const words = Array.from({ length: 70 }, (_, i) => w(`p${i}`, i * 0.3, i * 0.3 + 0.2));
    const { segments } = buildTranscript({ ...base, words });
    expect(segments.length).toBeGreaterThan(2);
    for (const segment of segments) expect(segment.words.length).toBeLessThanOrEqual(30);
  });

  it('cada segmento tiene id, inicio y fin tomados de sus palabras, y las palabras conservan sus tiempos', () => {
    const { segments } = buildTranscript({
      ...base,
      words: [w('Hola.', 1.5, 2), w('Adiós.', 4, 4.6)],
    });
    expect(segments.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(segments[1]).toMatchObject({ start: 4, end: 4.6 });
    expect(segments[1]?.words[0]).toEqual({ text: 'Adiós.', start: 4, end: 4.6 });
  });

  it('copia los datos del proyecto y no añade `wordTimings` (los tiempos son exactos)', () => {
    const transcript = buildTranscript({ ...base, words: [w('Hola.', 0)] });
    expect(transcript).toMatchObject(base);
    expect(transcript.wordTimings).toBeUndefined();
  });

  it('sin palabras no hay segmentos', () => {
    expect(buildTranscript({ ...base, words: [] }).segments).toEqual([]);
  });
});
