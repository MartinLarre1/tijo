import { describe, expect, it } from 'vitest';
import {
  clipRange,
  clipWords,
  defaultEdits,
  editsOf,
  editsToStore,
  endOfWord,
  isTrimmed,
  nearestEndWord,
  nearestStartWord,
  normalizeEdits,
  sameEdits,
  startOfWord,
  withCaptionStyle,
  withRange,
  wordIndexAt,
} from '../../src/core/clip';
import { formatPreciseTime, parsePreciseTime } from '../../src/core/format';
import type { FlatWord } from '../../src/core/sentences';
import { makeIdea } from '../helpers/builders';

const word = (text: string, start: number, end: number): FlatWord => ({
  text,
  start,
  end,
  segmentId: 's1',
});
// "uno" y "dos" van pegadas; antes de "tres" hay medio segundo de silencio.
const words = [
  word('uno', 1, 1.4),
  word('dos', 1.4, 2),
  word('tres', 2.5, 3),
  word('cuatro', 4, 5),
];
const idea = makeIdea('p', 1, { start: 10, end: 40 });

describe('tramo de una idea', () => {
  it('usa el recorte de la persona o, si no hay, el original', () => {
    expect(clipRange(idea)).toEqual({ start: 10, end: 40 });
    expect(isTrimmed(idea)).toBe(false);
    const edited = { ...idea, edits: { ...defaultEdits(idea), start: 12 } };
    expect(clipRange(edited)).toEqual({ start: 12, end: 40 });
    expect(isTrimmed(edited)).toBe(true);
  });
});

describe('ediciones', () => {
  it('no hay nada que guardar mientras sean las de partida', () => {
    const edits = editsOf(idea, 100);
    expect(editsToStore(idea, edits)).toBeUndefined();
    const changed = { ...edits, hookText: 'Hola' };
    expect(editsToStore(idea, changed)).toBe(changed);
  });

  it('sameEdits ignora el orden de las correcciones y una x que no se usa', () => {
    const a = defaultEdits(idea);
    const withText = (textOverrides: Record<string, string>) => ({
      ...a,
      captions: { ...a.captions, textOverrides },
    });
    expect(sameEdits(withText({ '2': 'b', '10': 'a' }), withText({ '10': 'a', '2': 'b' }))).toBe(
      true,
    );
    expect(sameEdits(withText({ '2': 'b' }), withText({ '2': 'c' }))).toBe(false);
    expect(sameEdits(withText({}), a)).toBe(true);
    expect(sameEdits({ ...a, crop: { ...a.crop, x: 0.3 } }, a)).toBe(true);
    expect(sameEdits({ ...a, crop: { ...a.crop, mode: 'manual', x: 0.3 } }, a)).toBe(false);
    // Un gancho vacío (activado, sin texto) no es lo mismo que no tener gancho.
    expect(sameEdits({ ...a, hookText: '' }, a)).toBe(false);
  });

  it('normalizeEdits corrige valores imposibles de un archivo importado', () => {
    const fixed = normalizeEdits(
      {
        start: 200,
        end: 5,
        crop: { mode: 'manual', x: 7, ratio: '9:16' },
        captions: { style: 'clean', fontSize: 9000, position: -2, lines: 2 },
      },
      100,
    );
    expect(fixed).toMatchObject({ start: 99, end: 100, crop: { x: 1 } });
    expect(fixed.captions).toMatchObject({ fontSize: 140, position: 0 });
  });

  it('withRange no deja un clip de menos de 1 s ni al revés, y no se sale del video', () => {
    const edits = defaultEdits(idea);
    expect(withRange(edits, { end: 10.5 }, 100)).toBeNull();
    expect(withRange(edits, { start: 50 }, 100)).toBeNull();
    expect(withRange(edits, { start: -3, end: 500 }, 100)).toMatchObject({ start: 0, end: 100 });
    expect(withRange(edits, { start: 12.3456 }, 100)?.start).toBe(12.346);
  });

  it('cambiar de estilo cambia el tamaño solo si la persona no eligió uno', () => {
    const edits = defaultEdits(idea);
    expect(withCaptionStyle(edits, 'karaoke').captions.fontSize).toBe(100);
    const custom = { ...edits, captions: { ...edits.captions, fontSize: 50 } };
    expect(withCaptionStyle(custom, 'karaoke').captions.fontSize).toBe(50);
  });
});

describe('ajustar a las palabras', () => {
  it('deja aire en los silencios sin invadir la palabra vecina', () => {
    expect(startOfWord(words, 2)).toBe(2.42);
    expect(endOfWord(words, 2, 10)).toBe(3.15);
    // Palabras pegadas: el corte va justo en la unión.
    expect(startOfWord(words, 1)).toBe(1.4);
    expect(endOfWord(words, 0, 10)).toBe(1.4);
    // Un silencio corto se reparte.
    const tight = [word('a', 0, 1), word('b', 1.1, 2)];
    expect(endOfWord(tight, 0, 2)).toBe(1.05);
    expect(startOfWord(tight, 1)).toBe(1.05);
  });

  it('no se sale del video por los extremos', () => {
    expect(startOfWord([word('a', 0.02, 1)], 0)).toBe(0.01);
    expect(endOfWord([word('a', 0, 1)], 0, 1)).toBe(1);
  });

  it('wordIndexAt: la palabra que suena, con margen para un salto impreciso del video', () => {
    expect(wordIndexAt(words, 0)).toBe(-1);
    expect(wordIndexAt(words, 1.5)).toBe(1);
    expect(wordIndexAt(words, 2.2)).toBe(1);
    expect(wordIndexAt(words, 2.48)).toBe(2);
    expect(wordIndexAt(words, 99)).toBe(3);
  });

  it('arrastrar un borde lo lleva a la palabra más cercana', () => {
    expect(nearestStartWord(words, 2.1)).toBe(2);
    expect(nearestStartWord(words, 0)).toBe(0);
    expect(nearestStartWord(words, 99)).toBe(3);
    expect(nearestEndWord(words, 2.7, 10)).toBe(2);
    expect(nearestEndWord(words, 2.4, 10)).toBe(1);
    expect(nearestEndWord(words, 99, 10)).toBe(3);
  });

  it('recortar en una palabra incluye exactamente esa palabra (ida y vuelta)', () => {
    for (let first = 0; first < words.length; first += 1) {
      for (let last = first; last < words.length; last += 1) {
        const range = { start: startOfWord(words, first), end: endOfWord(words, last, 10) };
        expect(clipWords(words, range)).toEqual({ first, last });
      }
    }
  });

  it('un tramo sin palabras no tiene ninguna', () => {
    const { first, last } = clipWords(words, { start: 3.2, end: 3.9 });
    expect(last).toBeLessThan(first);
  });
});

describe('tiempo exacto', () => {
  it('escribe y lee milisegundos', () => {
    expect(formatPreciseTime(725.34)).toBe('00:12:05.340');
    expect(formatPreciseTime(59.9996)).toBe('00:01:00.000');
    for (const seconds of [0, 0.001, 59.999, 3725.5]) {
      expect(parsePreciseTime(formatPreciseTime(seconds))).toBeCloseTo(seconds, 6);
    }
  });

  it('acepta formas cortas y rechaza lo que no se entiende', () => {
    expect(parsePreciseTime('1:05.5')).toBe(65.5);
    expect(parsePreciseTime(' 00:01:05,500 ')).toBe(65.5);
    expect(parsePreciseTime('65.5')).toBe(65.5);
    for (const bad of ['', 'abc', '1:75', '1:75:00', '-3', '1:2:3:4']) {
      expect(parsePreciseTime(bad)).toBeNull();
    }
  });
});
