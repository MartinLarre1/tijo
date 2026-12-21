import { describe, expect, it } from 'vitest';
import {
  availableTags,
  bestIdeaId,
  corpusCounts,
  DEFAULT_FILTER,
  excerpt,
  excerptFor,
  filterIdeas,
  highlightParts,
  ideaText,
  keywordsFor,
  queryTokens,
  sameText,
  stepActiveId,
  wordsInRange,
  type IdeaFilter,
} from '../../src/core/idea-filters';
import { defaultEdits } from '../../src/core/clip';
import type { Idea } from '../../src/core/types';
import { makeIdea, wordsFrom } from '../helpers/builders';

const words = wordsFrom([
  'El audio es lo primero que nota la audiencia.',
  'Un micrófono decente cuesta cuarenta dólares.',
  'La iluminación natural gana a cualquier lámpara barata.',
]);
const textOf = (idea: Idea) => ideaText(idea, words);

const ideas: Idea[] = [
  makeIdea('p', 1, { start: 0, end: 30, score: 70, title: 'Audio primero', tags: ['@claim'] }),
  makeIdea('p', 2, {
    start: 100,
    end: 120,
    score: 90,
    title: 'Micrófono barato',
    tags: ['@number'],
    favorite: true,
  }),
  makeIdea('p', 3, {
    start: 50,
    end: 95,
    score: 80,
    title: 'Luz natural',
    tags: ['@number', '@list'],
    status: 'selected',
  }),
  makeIdea('p', 4, { start: 200, end: 260, score: 95, title: 'Descartada', status: 'discarded' }),
  makeIdea('p', 5, { start: 300, end: 330, score: 60, title: 'Legado', status: 'favorite' }),
];

const filter = (patch: Partial<IdeaFilter> = {}): IdeaFilter => ({ ...DEFAULT_FILTER, ...patch });
const titles = (list: Idea[]) => list.map((i) => i.title);

describe('orden con recortes de la persona', () => {
  const trimmed = ideas.map((idea) =>
    idea.title === 'Micrófono barato'
      ? { ...idea, edits: { ...defaultEdits(idea), start: 10, end: 90 } }
      : idea,
  );
  it('ordena por el tramo ajustado, no por el original', () => {
    expect(titles(filterIdeas(trimmed, filter({ sort: 'duration' }), textOf))[0]).toBe(
      'Micrófono barato',
    );
    expect(titles(filterIdeas(trimmed, filter({ sort: 'order' }), textOf)).slice(0, 3)).toEqual([
      'Audio primero',
      'Micrófono barato',
      'Luz natural',
    ]);
  });
});

describe('wordsInRange e ideaText', () => {
  it('devuelve las palabras que caen en el tramo (búsqueda binaria, ordenadas)', () => {
    const second = wordsInRange(words, 5, 9);
    expect(second.length).toBeGreaterThan(0);
    expect(second.every((w) => w.end > 5 && w.start < 9)).toBe(true);
    expect(wordsInRange(words, 1000, 2000)).toEqual([]);
    expect(wordsInRange(words, -5, 0.01)).toHaveLength(1);
    expect(wordsInRange([], 0, 10)).toEqual([]);
  });

  it('ideaText une las palabras del tramo, y usa el recorte editado si lo hay', () => {
    const idea = makeIdea('p', 1, { start: 0, end: 1000 });
    expect(textOf(idea)).toContain('audio');
    expect(textOf(idea)).toContain('lámpara barata.');
    const edited = makeIdea('p', 1, {
      start: 0,
      end: 1000,
      edits: {
        start: 0,
        end: 1.5,
        crop: { mode: 'center', x: 0.5, ratio: '9:16' },
        captions: { style: 'clean', fontSize: 40, position: 0.8, lines: 2 },
      },
    });
    expect(textOf(edited)).not.toContain('lámpara');
    expect(textOf(edited).startsWith('El audio')).toBe(true);
  });
});

describe('filterIdeas', () => {
  it('por defecto oculta las descartadas y ordena de mayor a menor puntaje', () => {
    expect(titles(filterIdeas(ideas, DEFAULT_FILTER, textOf))).toEqual([
      'Micrófono barato',
      'Luz natural',
      'Audio primero',
      'Legado',
    ]);
  });

  it('"todas" incluye las descartadas', () => {
    expect(filterIdeas(ideas, filter({ status: 'all' }), textOf)).toHaveLength(5);
  });

  it('favoritas: cuenta la marca y también el estado heredado "favorite"; nunca las descartadas', () => {
    expect(titles(filterIdeas(ideas, filter({ status: 'favorites' }), textOf))).toEqual([
      'Micrófono barato',
      'Legado',
    ]);
    const discardedFavorite = makeIdea('p', 9, { favorite: true, status: 'discarded' });
    expect(filterIdeas([discardedFavorite], filter({ status: 'favorites' }), textOf)).toEqual([]);
  });

  it('para exportar: solo las seleccionadas; descartadas: solo esas', () => {
    expect(titles(filterIdeas(ideas, filter({ status: 'selected' }), textOf))).toEqual([
      'Luz natural',
    ]);
    expect(titles(filterIdeas(ideas, filter({ status: 'discarded' }), textOf))).toEqual([
      'Descartada',
    ]);
  });

  it('por etiqueta', () => {
    expect(titles(filterIdeas(ideas, filter({ tag: '@number' }), textOf))).toEqual([
      'Micrófono barato',
      'Luz natural',
    ]);
    expect(filterIdeas(ideas, filter({ tag: '@no-existe' }), textOf)).toEqual([]);
  });

  it('orden por aparición y por duración (de más larga a más corta)', () => {
    expect(titles(filterIdeas(ideas, filter({ sort: 'order' }), textOf))).toEqual([
      'Audio primero',
      'Luz natural',
      'Micrófono barato',
      'Legado',
    ]);
    expect(titles(filterIdeas(ideas, filter({ sort: 'duration' }), textOf))).toEqual([
      'Luz natural',
      'Audio primero',
      'Legado',
      'Micrófono barato',
    ]);
  });

  it('el empate de puntaje se resuelve por aparición en el video (estable)', () => {
    const tied = [
      makeIdea('p', 2, { score: 50, start: 200 }),
      makeIdea('p', 1, { score: 50, start: 10 }),
    ];
    expect(filterIdeas(tied, DEFAULT_FILTER, textOf).map((i) => i.start)).toEqual([10, 200]);
  });

  describe('búsqueda de texto', () => {
    it('busca en título, gancho y texto de la transcripción, sin tildes ni mayúsculas', () => {
      expect(titles(filterIdeas(ideas, filter({ query: 'MICROFONO' }), textOf))).toContain(
        'Audio primero',
      ); // por el texto del tramo
      expect(titles(filterIdeas(ideas, filter({ query: 'luz' }), textOf))).toContain('Luz natural'); // por el título
      const byHook = makeIdea('p', 7, {
        title: 'x',
        hook: 'Gancho secreto',
        start: 5000,
        end: 5030,
      });
      expect(filterIdeas([byHook], filter({ query: 'SECRETO' }), textOf)).toHaveLength(1);
    });

    it('todas las palabras deben aparecer (en cualquier orden)', () => {
      expect(
        filterIdeas(ideas, filter({ query: 'audio cuarenta' }), textOf).map((i) => i.title),
      ).toContain('Audio primero');
      expect(filterIdeas(ideas, filter({ query: 'audio zzzz' }), textOf)).toEqual([]);
    });

    it('una búsqueda vacía o de solo espacios no filtra', () => {
      expect(filterIdeas(ideas, filter({ query: '   ' }), textOf)).toHaveLength(4);
    });
  });

  it('no modifica la lista original', () => {
    const copy = [...ideas];
    filterIdeas(ideas, filter({ sort: 'order' }), textOf);
    expect(ideas).toEqual(copy);
  });
});

describe('etiquetas, mejor idea y navegación', () => {
  it('availableTags: sin repetir y ordenadas', () => {
    // 'gancho' es la etiqueta que `makeIdea` pone por defecto en las ideas 4 y 5.
    expect(availableTags(ideas)).toEqual(['@claim', '@list', '@number', 'gancho']);
    expect(availableTags([])).toEqual([]);
  });

  it('bestIdeaId ignora las descartadas', () => {
    expect(bestIdeaId(ideas)).toBe(ideas[1]?.id);
    expect(bestIdeaId([])).toBeUndefined();
    expect(bestIdeaId([makeIdea('p', 1, { status: 'discarded' })])).toBeUndefined();
  });

  it('stepActiveId avanza y retrocede sin salirse de la lista', () => {
    const visible = filterIdeas(ideas, filter({ sort: 'order' }), textOf);
    const ids = visible.map((i) => i.id);
    expect(stepActiveId(visible, null, 1)).toBe(ids[0]);
    expect(stepActiveId(visible, null, -1)).toBe(ids[ids.length - 1]);
    expect(stepActiveId(visible, ids[0] ?? null, 1)).toBe(ids[1]);
    expect(stepActiveId(visible, ids[1] ?? null, -1)).toBe(ids[0]);
    expect(stepActiveId(visible, ids[0] ?? null, -1)).toBe(ids[0]);
    expect(stepActiveId(visible, ids[ids.length - 1] ?? null, 1)).toBe(ids[ids.length - 1]);
    expect(stepActiveId(visible, 'no-existe', 1)).toBe(ids[0]);
    expect(stepActiveId([], null, 1)).toBeNull();
  });
});

describe('palabras clave y extracto', () => {
  const corpusText =
    'El micrófono mejora el audio. El micrófono importa. La iluminación importa. La lámpara importa. ' +
    'El eco arruina cualquier grabación porque el eco rebota en paredes desnudas.';
  const corpusWords = wordsFrom([corpusText]);

  it('corpusCounts cuenta solo palabras con contenido de 5 letras o más, sin tildes', () => {
    const counts = corpusCounts(corpusWords, 'es');
    expect(counts.get('microfono')).toBe(2);
    expect(counts.get('importa')).toBe(3);
    expect(counts.has('el')).toBe(false);
    expect(counts.has('eco')).toBe(false); // menos de 5 letras
  });

  it('keywordsFor prefiere lo que se repite en el fragmento y es raro en el resto del video', () => {
    const corpus = corpusCounts(corpusWords, 'es');
    const keywords = keywordsFor(
      'El micrófono importa y el micrófono cambia la grabación.',
      'es',
      corpus,
      2,
    );
    expect(keywords).toHaveLength(2);
    expect(keywords[0]).toBe('microfono');
    expect(keywordsFor('', 'es', corpus)).toEqual([]);
    expect(keywordsFor('a e i o u', 'es', corpus)).toEqual([]);
  });

  it('highlightParts marca las palabras clave sin tildes ni mayúsculas y conserva el texto original', () => {
    const parts = highlightParts('El Micrófono importa, y el micrófono suena.', ['microfono']);
    expect(parts.map((p) => p.text).join('')).toBe('El Micrófono importa, y el micrófono suena.');
    expect(parts.filter((p) => p.mark).map((p) => p.text)).toEqual(['Micrófono', 'micrófono']);
    expect(highlightParts('', ['x'])).toEqual([]);
    expect(highlightParts('sin coincidencias', ['otra'])).toEqual([
      { text: 'sin coincidencias', mark: false },
    ]);
  });

  it('excerpt recorta en límite de palabra y añade "…" solo si hizo falta', () => {
    expect(excerpt('texto corto', 220)).toBe('texto corto');
    const long = 'palabra '.repeat(80).trim();
    const cut = excerpt(long, 100);
    expect(cut.length).toBeLessThanOrEqual(101);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut.slice(0, -1).endsWith('palabra')).toBe(true);
  });

  describe('con una búsqueda activa', () => {
    const long =
      `${'relleno '.repeat(60)}el micrófono cambia todo en tu canal ${'más relleno '.repeat(30)}`.trim();

    it('sameText ignora mayúsculas, tildes y puntuación, pero no palabras de más', () => {
      expect(sameText('¿Cómo estás?', 'como estas')).toBe(true);
      expect(sameText('Un guion corto.', 'un GUION corto')).toBe(true);
      expect(sameText('Un guion corto', 'Un guion corto lo cambió todo')).toBe(false);
      expect(sameText('Título recortado…', 'Título recortado por largo')).toBe(false);
      expect(sameText('', '  ')).toBe(true);
    });

    it('queryTokens pliega mayúsculas y tildes y separa por espacios', () => {
      expect(queryTokens('  MicRÓfono   Barato ')).toEqual(['microfono', 'barato']);
      expect(queryTokens('   ')).toEqual([]);
    });

    it('excerptFor arranca unas palabras antes de la primera coincidencia, con "…" delante', () => {
      const result = excerptFor(long, queryTokens('microfono'));
      expect(result.startsWith('…')).toBe(true);
      expect(result).toContain('micrófono');
      expect(result.indexOf('micrófono')).toBeLessThan(60);
      expect(result.length).toBeLessThanOrEqual(222);
    });

    it('sin búsqueda, sin coincidencia o con la coincidencia al principio, es el extracto de siempre', () => {
      expect(excerptFor(long, [])).toBe(excerpt(long));
      expect(excerptFor(long, queryTokens('zzzzz'))).toBe(excerpt(long));
      const early = `el micrófono primero ${'y luego relleno '.repeat(40)}`;
      expect(excerptFor(early, queryTokens('microfono'))).toBe(excerpt(early));
      expect(excerptFor('texto corto con micrófono', queryTokens('microfono'))).toBe(
        'texto corto con micrófono',
      );
    });

    it('highlightParts marca las palabras que contienen la búsqueda, no solo las que son iguales', () => {
      const parts = highlightParts('Microfonos baratos y un micrófono', [], ['microfono']);
      expect(parts.filter((p) => p.mark).map((p) => p.text)).toEqual(['Microfonos', 'micrófono']);
      expect(highlightParts('algo', [], [''])[0]?.mark).toBe(false);
    });
  });
});
