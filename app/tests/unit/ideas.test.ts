import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ideaText } from '../../src/core/idea-filters';
import {
  autoCount,
  DEFAULT_SENSITIVITY_LEVEL,
  generateIdeas,
  isUntouched,
  makeTitle,
  resolveLanguage,
  sensitivityFactor,
  targetCount,
  type IdeasOptions,
} from '../../src/core/ideas';
import { overlapRatio } from '../../src/core/segment';
import { flattenWords } from '../../src/core/sentences';
import type { Idea, Transcript } from '../../src/core/types';
import { makeIdea, transcriptFrom } from '../helpers/builders';

const transcript = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../fixtures/transcript-3min.json'), 'utf8'),
) as Transcript;
const words = flattenWords(transcript);

function run(overrides: Partial<IdeasOptions> = {}, source: Transcript = transcript) {
  let n = 0;
  return generateIdeas(source, {
    projectId: 'p1',
    minLen: 20,
    maxLen: 60,
    style: 'auto',
    count: 'auto',
    maxIdeas: 100,
    makeId: () => `i${++n}`,
    ...overrides,
  });
}

describe('generateIdeas sobre el guion de 3 minutos (revisado a mano)', () => {
  const ideas = run();

  it('propone pocas ideas, buenas: 4 con la sensibilidad por defecto', () => {
    expect(DEFAULT_SENSITIVITY_LEVEL).toBe(2);
    expect(ideas).toHaveLength(4);
  });

  it('son estas 4, en orden de aparición (referencia revisada a mano el 2026-12-21)', () => {
    // Si ajustas pesos y esto cambia, revisa las ideas a mano antes de actualizar la referencia.
    expect(ideas.map((i) => Math.round(i.start))).toEqual([1, 33, 161, 184]);
    expect(ideas.map((i) => i.title)).toEqual([
      '¿Sabes cuál es el error más común al montar un estudio en casa?',
      'Un micrófono decente cuesta unos cuarenta dólares y cambia todo',
      'Un guion corto de cinco puntos lo cambió todo',
      'Prepara el audio, cuida la luz y escribe cinco puntos antes de grabar',
    ]);
  });

  it('cada idea empieza y termina exactamente en el borde de una palabra (cortes limpios)', () => {
    for (const idea of ideas) {
      expect(words.some((w) => w.start === idea.start)).toBe(true);
      expect(words.some((w) => w.end === idea.end)).toBe(true);
    }
  });

  it('respetan el rango de duración pedido y no se solapan más de la mitad', () => {
    for (const idea of ideas) {
      expect(idea.end - idea.start).toBeGreaterThanOrEqual(20);
      expect(idea.end - idea.start).toBeLessThanOrEqual(60);
    }
    for (const [i, a] of ideas.entries()) {
      for (const b of ideas.slice(i + 1)) expect(overlapRatio(a, b)).toBeLessThanOrEqual(0.5);
    }
  });

  it('tienen la forma de una idea nueva: ids únicos, estado "new", origen "heuristic"', () => {
    expect(new Set(ideas.map((i) => i.id)).size).toBe(ideas.length);
    for (const idea of ideas) {
      expect(idea).toMatchObject({ projectId: 'p1', status: 'new', origin: 'heuristic' });
      expect(Number.isInteger(idea.score)).toBe(true);
      expect(idea.score).toBeGreaterThan(50);
      expect(idea.score).toBeLessThanOrEqual(100);
      expect(idea.title.length).toBeGreaterThan(0);
      expect(idea.title.length).toBeLessThanOrEqual(71);
      expect(idea.hook.length).toBeGreaterThan(0);
      expect(idea.scoreBreakdown).toBeDefined();
    }
  });

  it('cada idea explica por qué con 1 a 3 razones reales, todas como códigos "@"', () => {
    for (const idea of ideas) {
      expect(idea.why.length).toBeGreaterThanOrEqual(1);
      expect(idea.why.length).toBeLessThanOrEqual(3);
      for (const code of [...idea.why, ...idea.tags]) expect(code).toMatch(/^@[a-z]+(\.[a-z]+)?$/);
    }
    // La primera arranca con "¿Sabes cuál es el error más común…?": gancho de afirmación fuerte.
    expect(ideas[0]?.why).toContain('@hook.claim');
    expect(ideas[0]?.tags).toContain('@claim');
    // La tercera cierra con una conclusión ("al final, nadie recuerda la cámara").
    expect(ideas[2]?.why).toContain('@closing.conclusion');
  });

  it('el texto de cada idea es el de la transcripción dentro de su tramo, y empieza en su gancho', () => {
    for (const idea of ideas) {
      const text = ideaText(idea, words);
      expect(text.startsWith(idea.hook.split(' ').slice(0, 3).join(' '))).toBe(true);
    }
  });

  it('es determinista: mismas entradas, mismo resultado', () => {
    expect(run()).toEqual(run());
  });

  it('más sensibilidad da más ideas, y las de menos sensibilidad siguen estando entre ellas', () => {
    const counts = [0, 1, 2, 3, 4].map((level) => run({ sensitivityLevel: level }).length);
    for (let i = 1; i < counts.length; i += 1) {
      expect(counts[i]).toBeGreaterThanOrEqual(counts[i - 1] ?? 0);
    }
    expect(counts[0]).toBeLessThan(counts[4] ?? 0);
    const few = run({ sensitivityLevel: 0 });
    const many = run({ sensitivityLevel: 4 });
    for (const idea of few) {
      expect(many.some((other) => other.start === idea.start && other.end === idea.end)).toBe(true);
    }
  });

  it('las ideas de más sensibilidad puntúan por debajo de las mejores', () => {
    const top = Math.min(...ideas.map((i) => i.score));
    const extra = run({ sensitivityLevel: 4 }).filter(
      (i) => !ideas.some((o) => o.start === i.start && o.end === i.end),
    );
    expect(extra.length).toBeGreaterThan(0);
    for (const idea of extra) expect(idea.score).toBeLessThanOrEqual(top);
  });

  it('respeta una cantidad pedida, el tope del plan y el rango de duración', () => {
    expect(run({ count: 3 })).toHaveLength(3);
    expect(run({ count: 8, sensitivityLevel: 4, maxIdeas: 2 })).toHaveLength(2);
    const narrow = run({ minLen: 30, maxLen: 40, sensitivityLevel: 4 });
    for (const idea of narrow) {
      expect(idea.end - idea.start).toBeGreaterThanOrEqual(30);
      expect(idea.end - idea.start).toBeLessThanOrEqual(40);
    }
  });

  it('con tramos excluidos no propone nada que se les solape, y sí cubre otras zonas', () => {
    const range = { start: 0, end: 100 };
    const exclude = [range];
    const result = run({ exclude, count: 5, sensitivityLevel: 4 });
    expect(result.length).toBeGreaterThan(0);
    for (const idea of result) expect(overlapRatio(idea, range)).toBeLessThanOrEqual(0.5);
    expect(result.some((idea) => idea.start > 100)).toBe(true);
  });

  it('los datos de energía de audio influyen en el puntaje', () => {
    const base = run();
    const loud = run({ energy: (start) => (start > 150 ? 1 : 0.1) });
    const baseLate = base.find((i) => i.start > 150);
    const loudLate = loud.find((i) => i.start === baseLate?.start);
    expect(baseLate).toBeDefined();
    expect(loudLate?.score).toBeGreaterThan(baseLate?.score ?? 100);
    expect(loudLate?.scoreBreakdown).toHaveProperty('energy');
    expect(base[0]?.scoreBreakdown).not.toHaveProperty('energy');
  });

  it('un estilo distinto cambia el puntaje pero no rompe las reglas', () => {
    const didactic = run({ style: 'didactic' });
    expect(didactic.length).toBeGreaterThan(0);
    for (const idea of didactic) expect(idea.end - idea.start).toBeLessThanOrEqual(60);
  });
});

describe('generateIdeas: otros casos', () => {
  it('sin texto o con muy pocas palabras no hay ideas', () => {
    expect(run({}, transcriptFrom([]))).toEqual([]);
    expect(run({}, transcriptFrom(['Hola amigos']))).toEqual([]);
  });

  it('un video corto (menos que el mínimo) produce una sola idea con todo el contenido', () => {
    const short = transcriptFrom([
      '¿Sabes cuál es el error más común al grabar en casa y cómo se evita sin gastar dinero?',
      'Cierra la puerta y habla cerca del micrófono.',
    ]);
    const ideas = run({}, short);
    expect(ideas).toHaveLength(1);
    expect(ideas[0]?.start).toBe(short.segments[0]?.start);
  });

  it('funciona en inglés: detecta ganchos y cierres en ese idioma', () => {
    const english = transcriptFrom(
      [
        'The biggest mistake new creators make is ignoring the audio of their videos.',
        'People forgive average video but they never forgive bad sound in a recording.',
        'A decent microphone costs about forty dollars and it changes everything for you.',
        'Put it ten centimeters from your mouth and record a thirty second test first.',
        'This simple habit saves hours of editing and fixes most problems before they start.',
        'In short, fix the sound first and the rest of your video will improve a lot.',
      ],
      { language: 'en' },
    );
    expect(resolveLanguage(english)).toBe('en');
    const ideas = run({ minLen: 15 }, english);
    expect(ideas.length).toBeGreaterThanOrEqual(1);
    expect(ideas[0]?.why).toContain('@hook.claim');
  });
});

describe('ayudas de generateIdeas', () => {
  it('cantidad automática: ~18 por hora, entre 4 y 30', () => {
    expect(autoCount(60)).toBe(4);
    expect(autoCount(3600)).toBe(18);
    expect(autoCount(2 * 3600)).toBe(30);
    expect(autoCount(10 * 3600)).toBe(30);
  });

  it('la sensibilidad escala la cantidad y se mantiene dentro de 1..tope', () => {
    expect([0, 1, 2, 3, 4].map(sensitivityFactor)).toEqual([0.5, 0.75, 1, 1.5, 2]);
    expect(sensitivityFactor(-5)).toBe(0.5);
    expect(sensitivityFactor(99)).toBe(2);
    expect(targetCount(3600, { count: 'auto', sensitivityLevel: 4, maxIdeas: 100 })).toBe(36);
    expect(targetCount(3600, { count: 'auto', sensitivityLevel: 0, maxIdeas: 100 })).toBe(9);
    expect(targetCount(3600, { count: 10, maxIdeas: 100 })).toBe(10);
    expect(targetCount(3600, { count: 'auto', maxIdeas: 5 })).toBe(5);
    expect(targetCount(10, { count: 1, sensitivityLevel: 0, maxIdeas: 5 })).toBe(1);
  });

  it('makeTitle: quita muletillas iniciales, capitaliza, quita el punto y recorta a ~70 caracteres', () => {
    expect(makeTitle('Y entonces la luz natural gana a casi todo.')).toBe(
      'La luz natural gana a casi todo',
    );
    expect(makeTitle('pero este es el punto')).toBe('Este es el punto');
    expect(makeTitle('Y sí.')).toBe('Y sí');
    expect(makeTitle('¿Qué pasa con el fondo?')).toBe('¿Qué pasa con el fondo?');
    const long = makeTitle(
      'Esta es una frase demasiado larga que sigue y sigue sin parar hasta pasar cualquier límite razonable de título.',
    );
    expect(long.length).toBeLessThanOrEqual(71);
    expect(long.endsWith('…')).toBe(true);
    expect(long).not.toMatch(/\s…$/);
  });

  it('resolveLanguage usa el idioma de la transcripción si es es/en, y si no lo detecta', () => {
    expect(resolveLanguage({ ...transcript, language: 'en' })).toBe('en');
    expect(resolveLanguage({ ...transcript, language: 'auto' })).toBe('es');
    expect(resolveLanguage({ ...transcript, language: 'fr' })).toBe('es');
  });

  it('isUntouched: solo las ideas automáticas que nadie tocó se pueden reemplazar', () => {
    // El título de una idea automática es `makeTitle(gancho)`; `makeIdea` pone otro, así que lo igualamos.
    const fresh = (overrides: Partial<Idea> = {}) =>
      makeIdea('p', 1, {
        hook: 'El audio manda.',
        title: makeTitle('El audio manda.'),
        ...overrides,
      });
    expect(isUntouched(fresh())).toBe(true);
    expect(isUntouched(fresh({ favorite: true }))).toBe(false);
    expect(isUntouched(fresh({ status: 'favorite' }))).toBe(false);
    expect(isUntouched(fresh({ status: 'selected' }))).toBe(false);
    expect(isUntouched(fresh({ status: 'discarded' }))).toBe(false);
    expect(isUntouched(fresh({ origin: 'manual' }))).toBe(false);
    // Una idea de IA se compara con el título que propuso la IA, que no sale del gancho.
    const ai = fresh({ origin: 'ai', title: 'Título de la IA', suggestedTitle: 'Título de la IA' });
    expect(isUntouched(ai)).toBe(true);
    expect(isUntouched({ ...ai, title: 'Lo renombré yo' })).toBe(false);
    expect(isUntouched(fresh({ title: 'Lo renombré yo' }))).toBe(false);
    expect(
      isUntouched(
        fresh({
          edits: {
            start: 1,
            end: 9,
            crop: { mode: 'center', x: 0.5, ratio: '9:16' },
            captions: { style: 'clean', fontSize: 40, position: 0.8, lines: 2 },
          },
        }),
      ),
    ).toBe(false);
  });
});
