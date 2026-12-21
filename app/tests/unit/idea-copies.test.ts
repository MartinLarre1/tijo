import { describe, expect, it } from 'vitest';
import { clipRange, clipWords, defaultEdits } from '../../src/core/clip';
import { duplicateIdea, splitIdea } from '../../src/core/idea-copies';
import { describeRange, isUntouched, makeTitle } from '../../src/core/ideas';
import { flattenWords } from '../../src/core/sentences';
import { makeIdea, transcriptFrom } from '../helpers/builders';

const transcript = transcriptFrom([
  '¿Sabes cuál es el error más común al grabar?',
  'Casi todos gastan en la cámara y se olvidan del audio.',
  'Un micrófono de cuarenta dólares cambia todo tu canal.',
  'En resumen, cuida el audio antes que la imagen.',
]);
const words = flattenWords(transcript);
const { duration } = transcript;
const idea = makeIdea('p', 1, { start: 0, end: duration, status: 'selected', favorite: true });
const edits = { ...defaultEdits(idea), hookText: 'Ojo con esto' };
const context = {
  words,
  duration,
  id: 'nueva',
  describe: (range: { start: number; end: number }) =>
    describeRange(transcript, range, { style: 'auto' }),
};
const startOf = (text: string) => words.findIndex((w) => w.text === text);

describe('duplicateIdea', () => {
  it('copia los ajustes, empieza sin marcas y no se pierde al volver a analizar', () => {
    const copy = duplicateIdea(idea, edits, { id: 'copia', title: 'Título (copia)' });
    expect(copy).toMatchObject({ id: 'copia', status: 'new', favorite: false, edits });
    expect(isUntouched(copy)).toBe(false);
    const plain = duplicateIdea(idea, defaultEdits(idea), { id: 'c', title: makeTitle(idea.hook) });
    expect(plain.edits).toBeUndefined();
    expect(isUntouched(plain)).toBe(false);
  });
});

describe('splitIdea', () => {
  it('reparte las palabras entre las dos partes, sin perder ni repetir ninguna', () => {
    const at = startOf('Un');
    const parts = splitIdea(idea, edits, at, context);
    if (!parts) throw new Error('no se pudo dividir');
    expect(clipWords(words, parts.first)).toEqual({ first: 0, last: at - 1 });
    expect(clipWords(words, clipRange(parts.second))).toEqual({
      first: at,
      last: words.length - 1,
    });
    expect(parts.first.end).toBeLessThanOrEqual(clipRange(parts.second).start);
  });

  it('la segunda parte tiene su propio título y puntaje, y no hereda el gancho escrito', () => {
    const second = splitIdea(idea, edits, startOf('Un'), context)?.second;
    expect(second).toMatchObject({ id: 'nueva', projectId: 'p', status: 'new', origin: 'manual' });
    expect(second?.title).toBe('Un micrófono de cuarenta dólares cambia todo tu canal');
    expect(second?.score).toBeGreaterThan(0);
    expect(second?.why.length).toBeGreaterThan(0);
    expect(second?.edits).toBeUndefined();
  });

  it('las dos partes conservan el encuadre, los subtítulos y las correcciones', () => {
    const at = startOf('Un');
    const custom = {
      ...edits,
      crop: { mode: 'manual', x: 0.3, ratio: '4:5' } as const,
      captions: {
        style: 'karaoke',
        fontSize: 90,
        position: 0.2,
        lines: 1,
        textOverrides: { [String(at + 1)]: 'micro' },
      } as const,
    };
    const parts = splitIdea(idea, custom, at, context);
    for (const part of [parts?.first, parts?.second.edits]) {
      expect(part).toMatchObject({ crop: custom.crop, captions: custom.captions });
    }
    expect(parts?.first.hookText).toBe('Ojo con esto');
    expect(parts?.second.edits).not.toHaveProperty('hookText');
  });

  it('no divide si alguna parte quedaría vacía o demasiado corta', () => {
    expect(splitIdea(idea, edits, 0, context)).toBeNull();
    expect(splitIdea(idea, edits, 1, context)).toBeNull();
    expect(splitIdea(idea, edits, words.length - 1, context)).toBeNull();
    expect(splitIdea(idea, edits, words.length, context)).toBeNull();
  });
});
