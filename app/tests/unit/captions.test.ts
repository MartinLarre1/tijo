import { describe, expect, it } from 'vitest';
import {
  buildCaptions,
  captionLayout,
  cueAt,
  editBlockText,
  type CaptionBlock,
  type TextOverrides,
} from '../../src/core/captions';
import { wordsFrom } from '../helpers/builders';

const words = wordsFrom([
  'El audio es lo primero que nota la audiencia.',
  'Un micrófono decente cuesta cuarenta dólares.',
]);
const all = { start: 0, end: 20 };
const layout = { maxChars: 16, maxLines: 2 };
const build = (overrides?: TextOverrides, range = all) =>
  buildCaptions(words, range, layout, overrides);
const texts = (blocks: CaptionBlock[]) =>
  blocks.flatMap((b) => b.cues).map((c) => c.lines.map((l) => l.map((w) => w.text).join(' ')));
const edit = (text: string, blockIndex = 0, current?: TextOverrides) => {
  const block = build(current)[blockIndex];
  if (!block) throw new Error('no hay bloque');
  return editBlockText(words, block, text, current);
};

describe('buildCaptions', () => {
  it('respeta el ancho y las líneas, y corta al terminar una oración', () => {
    expect(texts(build())).toEqual([
      ['El audio es lo', 'primero que nota'],
      ['la audiencia.'],
      ['Un micrófono', 'decente cuesta'],
      ['cuarenta', 'dólares.'],
    ]);
  });

  it('los subtítulos van en orden, sin solaparse, dentro del clip y duran al menos 1 s si hay sitio', () => {
    const range = { start: 1, end: 6 };
    const cues = build(undefined, range).flatMap((b) => b.cues);
    cues.forEach((cue, i) => {
      const limit = cues[i + 1]?.start ?? range.end;
      expect(cue.start).toBeGreaterThanOrEqual(range.start);
      expect(cue.end).toBeLessThanOrEqual(limit);
      expect(cue.end - cue.start).toBeGreaterThanOrEqual(Math.min(1, limit - cue.start) - 1e-9);
    });
  });

  it('un tramo sin palabras no tiene subtítulos', () => {
    expect(build(undefined, { start: 15, end: 20 })).toEqual([]);
  });

  it('achica la letra solo cuando una palabra no cabe a lo ancho', () => {
    const long = wordsFrom(['Otorrinolaringología avanzada']);
    const cues = buildCaptions(long, all, { maxChars: 10, maxLines: 1 }).flatMap((b) => b.cues);
    expect(cues[0]?.scale).toBeCloseTo(0.5);
    expect(cues[1]?.scale).toBe(1);
  });

  it('cueAt encuentra el que se ve', () => {
    const cues = build().flatMap((b) => b.cues);
    expect(cueAt(cues, 0)).toBe(cues[0]);
    expect(cueAt(cues, cues[1]?.start ?? 0)).toBe(cues[1]);
    expect(cueAt(cues, 19)).toBeUndefined();
  });

  it('una letra más grande deja menos caracteres por línea', () => {
    const chars = (fontSize: number) =>
      captionLayout({ style: 'clean', fontSize, lines: 2 }).maxChars;
    expect(chars(64)).toBe(27);
    expect(chars(120)).toBeLessThan(chars(64));
  });
});

describe('corregir el texto', () => {
  it('cambiar una palabra solo guarda esa palabra', () => {
    expect(edit('El audio es lo primero que notó')).toEqual({ '6': 'notó' });
  });

  it('volver al texto original no deja ninguna corrección', () => {
    const changed = edit('Otra cosa');
    expect(edit('El audio es lo primero que nota', 0, changed)).toBeUndefined();
  });

  it('lo que se escribe es lo que se lee, sea cual sea el cambio', () => {
    for (const text of [
      'El audio',
      'Primero el audio es lo que nota',
      'El audio claro y limpio es lo primero que nota siempre',
      'nada que ver con lo anterior',
      'x',
      '',
    ]) {
      expect(build(edit(text))[0]?.text).toBe(text);
    }
  });

  it('las palabras que no cambian conservan su tiempo', () => {
    const before = build()[0]?.cues.flatMap((c) => c.lines.flat()) ?? [];
    const after = build(edit('El sonido bueno es lo primero que nota'))[0]?.cues ?? [];
    const flat = after.flatMap((c) => c.lines.flat());
    const timeOf = (list: typeof before, text: string) => list.find((w) => w.text === text)?.start;
    for (const text of ['El', 'es', 'primero', 'nota']) {
      expect(timeOf(flat, text)).toBe(timeOf(before, text));
    }
  });

  it('un texto más largo que el bloque se reparte en varios subtítulos sin tocar los demás bloques', () => {
    const blocks = build(edit('El audio claro y limpio es lo primero que nota siempre la gente'));
    expect(blocks[0]?.cues.length).toBeGreaterThan(1);
    expect(blocks.slice(1).map((b) => b.text)).toEqual(
      build()
        .slice(1)
        .map((b) => b.text),
    );
  });

  it('un bloque vacío no se muestra, pero se puede recuperar', () => {
    const blocks = build(edit(''));
    expect(blocks[0]).toMatchObject({
      text: '',
      original: 'El audio es lo primero que nota',
      cues: [],
    });
  });

  it('la corrección sigue en su palabra aunque se mueva el inicio o cambie el agrupado', () => {
    const overrides = edit('Un micro', 2);
    const moved = build(overrides, { start: 1.5, end: 20 });
    expect(moved.map((b) => b.text).join(' ')).toContain('audiencia. Un micro');
    const wide = buildCaptions(words, all, { maxChars: 42, maxLines: 2 }, overrides);
    expect(wide.map((b) => b.text)).toEqual([
      'El audio es lo primero que nota la audiencia.',
      'Un micro cuarenta dólares.',
    ]);
  });

  it('editar un bloque conserva las correcciones de los otros', () => {
    const first = edit('El sonido es lo primero que nota');
    expect(edit('la gente.', 1, first)).toEqual({ '1': 'sonido', '8': 'gente.' });
  });
});
