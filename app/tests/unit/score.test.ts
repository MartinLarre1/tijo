import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCandidates } from '../../src/core/segment';
import { flattenWords, splitSentences } from '../../src/core/sentences';
import {
  DEFAULT_SCORE_CONFIG,
  referenceSpeechRate,
  scoreCandidate,
  styleConfig,
  type ScoreConfig,
} from '../../src/core/score';
import type { Transcript } from '../../src/core/types';
import { sentencesFrom } from '../helpers/builders';

type Options = { gap?: number; wps?: number; energy?: (s: number, e: number) => number | null };

/** Puntúa un clip formado por todas las frases dadas (una frase por segmento). */
function score(texts: string[], { gap, wps, energy }: Options = {}, config?: ScoreConfig) {
  const sentences = sentencesFrom(texts, { gap, wps });
  const [candidate] = buildCandidates(sentences, 'es', { minLen: 1, maxLen: 999 }).filter(
    (c) => c.first === 0 && c.last === sentences.length - 1,
  );
  if (!candidate) throw new Error('sin candidato');
  return scoreCandidate(candidate, {
    lang: 'es',
    referenceRate: 2.5,
    energy,
    config: config ?? DEFAULT_SCORE_CONFIG,
  });
}

const FILLER = 'La luz natural entra por la ventana y el audio mejora cuando cierras la puerta.';
const CLOSE = 'En resumen, cuida el sonido primero.';

describe('scoreCandidate: criterios', () => {
  it('gancho: una pregunta o una afirmación fuerte al inicio supera a una frase neutra', () => {
    const neutral = score(['El micrófono está sobre la mesa de la sala.', FILLER, CLOSE]);
    const question = score(['¿Sabes cuál es el error más común?', FILLER, CLOSE]);
    const claim = score(['Nadie te dice esto sobre el micrófono.', FILLER, CLOSE]);
    expect(question.breakdown.hook).toBeGreaterThan(neutral.breakdown.hook ?? 1);
    expect(claim.breakdown.hook).toBe(1);
    expect(claim.score).toBeGreaterThan(neutral.score);
    expect(claim.reasons).toContain('@hook.claim');
    expect(neutral.reasons.some((r) => r.startsWith('@hook'))).toBe(false);
  });

  it('un gancho con cifra es un gancho de tipo "number"', () => {
    const result = score(['Hay tres errores que arruinan tu audio.', FILLER, CLOSE]);
    expect(result.breakdown.hook).toBe(0.7);
    expect(result.reasons).toContain('@hook.number');
  });

  it('"siempre/nunca" son una señal débil: no cuentan como gancho ni dan razón', () => {
    const result = score(['Graba siempre en un cuarto con alfombra.', FILLER, CLOSE]);
    expect(result.breakdown.hook).toBe(0.5);
    expect(result.reasons.some((r) => r.startsWith('@hook'))).toBe(false);
  });

  it('cierre: terminar en una conclusión supera a terminar a media explicación', () => {
    const plain = score([
      'Nadie te dice esto sobre el micrófono.',
      FILLER,
      'La habitación tiene una alfombra gruesa en el suelo de madera del fondo.',
    ]);
    const closing = score(['Nadie te dice esto sobre el micrófono.', FILLER, CLOSE]);
    expect(closing.breakdown.closing).toBe(1);
    expect(plain.breakdown.closing).toBeLessThan(1);
    expect(closing.score).toBeGreaterThan(plain.score);
    expect(closing.reasons).toContain('@closing.conclusion');
    expect(closing.tags).toContain('@conclusion');
  });

  it('un clip que termina cortado se descuenta', () => {
    const open = score(['Nadie te dice esto sobre el micrófono.', FILLER, 'Y todo cambia cuando']);
    expect(open.candidate.endsCut).toBe(true);
    expect(open.breakdown.endPenalty).toBe(DEFAULT_SCORE_CONFIG.endPenalty);
    expect(open.breakdown.closing).toBe(0);
  });

  it('muletillas: más "eh / o sea" por cada 100 palabras bajan su criterio', () => {
    const clean = score(['Nadie te dice esto sobre el micrófono.', FILLER, CLOSE]);
    const filled = score([
      'Eh, nadie te dice esto sobre el micrófono, o sea.',
      'Eh, como que la luz entra por la ventana, o sea, y el audio mejora.',
      CLOSE,
    ]);
    expect(clean.breakdown.fillers).toBe(1);
    expect(filled.breakdown.fillers).toBeLessThan(0.5);
    expect(filled.score).toBeLessThan(clean.score);
  });

  it('pausas largas dentro del clip bajan su criterio', () => {
    const smooth = score(['Nadie te dice esto sobre el micrófono.', FILLER, CLOSE], { gap: 0.3 });
    const choppy = score(['Nadie te dice esto sobre el micrófono.', FILLER, CLOSE], { gap: 2.5 });
    expect(smooth.breakdown.pauses).toBe(1);
    expect(choppy.breakdown.pauses).toBeLessThan(0.5);
  });

  it('ritmo: hablar a la velocidad habitual del video supera a ir muy lento o muy rápido', () => {
    const texts = ['Nadie te dice esto sobre el micrófono.', FILLER, CLOSE];
    const normal = score(texts, { wps: 2.5 });
    const slow = score(texts, { wps: 1.2 });
    const fast = score(texts, { wps: 5 });
    expect(normal.breakdown.pace).toBeGreaterThan(0.85);
    expect(slow.breakdown.pace).toBeLessThan(normal.breakdown.pace ?? 0);
    expect(fast.breakdown.pace).toBeLessThan(normal.breakdown.pace ?? 0);
  });

  it('las razones salen en orden de informatividad, máximo tres, y lo genérico va al final', () => {
    const rich = score([
      'Nadie te dice esto sobre el micrófono.',
      'Un micrófono decente cuesta unos cuarenta dólares en Madrid y dura cinco años.',
      CLOSE,
    ]);
    expect(rich.reasons.slice(0, 2)).toEqual(['@hook.claim', '@number.concrete']);
    expect(rich.reasons).toHaveLength(3);
    // "autonomía" y "habla limpia" las cumple casi cualquier clip: nunca desplazan a gancho, cifras o cierre.
    const generic = ['@autonomy.standalone', '@speech.clean', '@duration.ideal'];
    expect(rich.reasons.some((r) => generic.includes(r))).toBe(false);
  });

  it('autonomía: empezar con "Eso…" o remitir a lo dicho antes baja el criterio', () => {
    const standalone = score(['El micrófono cambia todo el resultado final.', FILLER, CLOSE]);
    const dependent = score(['Eso mismo es lo que te decía, como te decía antes.', FILLER, CLOSE]);
    expect(standalone.breakdown.autonomy).toBe(1);
    expect(dependent.breakdown.autonomy).toBeLessThan(0.5);
    expect(dependent.candidate.startsMidIdea).toBe(true);
    expect(dependent.breakdown.startPenalty).toBe(DEFAULT_SCORE_CONFIG.startPenalty);
  });

  it('duración: la curva favorece ~38 s y cae hacia los extremos', () => {
    // 2,5 palabras/s: 11 palabras ≈ 4 s; construimos clips de distinta duración repitiendo frases.
    const sentence = 'Un micrófono decente cuesta unos cuarenta dólares y cambia todo.';
    const make = (n: number) =>
      score(
        Array.from({ length: n }, () => sentence),
        { gap: 0.2 },
      );
    const short = make(2);
    const ideal = make(9);
    const long = make(30);
    const seconds = (r: { candidate: { duration: number } }) => r.candidate.duration;
    expect(seconds(short)).toBeLessThan(15);
    expect(seconds(ideal)).toBeGreaterThan(25);
    expect(seconds(ideal)).toBeLessThan(50);
    expect(seconds(long)).toBeGreaterThan(90);
    expect(ideal.breakdown.duration).toBeGreaterThan(0.85);
    expect(short.breakdown.duration).toBeLessThan(ideal.breakdown.duration ?? 0);
    expect(long.breakdown.duration).toBeLessThan(0.1);
  });

  it('densidad: cifras y palabras con contenido suben el criterio frente a relleno', () => {
    const dense = score([
      'Un micrófono decente cuesta unos cuarenta dólares en Madrid.',
      'Grabar con alfombra reduce el eco hasta treinta por ciento.',
      CLOSE,
    ]);
    const vague = score([
      'Pues eso es lo que es y así es como se hace, ya sabes.',
      'Entonces pues es lo que es y no hay más que eso, la verdad.',
      'Pues eso, así es todo y ya está bien así.',
    ]);
    expect(dense.breakdown.density).toBeGreaterThan(vague.breakdown.density ?? 1);
    expect(dense.reasons).toContain('@number.concrete');
  });
});

describe('scoreCandidate: energía de audio', () => {
  const texts = ['Nadie te dice esto sobre el micrófono.', FILLER, CLOSE];

  it('sin datos de audio el criterio no existe y su peso se reparte entre los demás', () => {
    const result = score(texts);
    expect('energy' in result.breakdown).toBe(false);
    expect(result.score).toBeGreaterThan(0);
    expect(result.score).toBeLessThanOrEqual(100);
  });

  it('con datos de audio se incluye, y un clip enérgico puntúa más que uno plano', () => {
    const loud = score(texts, { energy: () => 0.9 });
    const flat = score(texts, { energy: () => 0.2 });
    expect(loud.breakdown.energy).toBe(1);
    expect(flat.breakdown.energy).toBe(0);
    expect(loud.score).toBeGreaterThan(flat.score);
  });

  it('un cálculo de energía que devuelve null equivale a no tener datos', () => {
    expect('energy' in score(texts, { energy: () => null }).breakdown).toBe(false);
  });
});

describe('scoreCandidate: forma del resultado', () => {
  it('puntaje entero entre 0 y 100, hasta 3 razones y 3 etiquetas, todas con prefijo "@"', () => {
    const result = score(['¿Sabes cuál es el error más común?', FILLER, CLOSE]);
    expect(Number.isInteger(result.score)).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.reasons.length).toBeLessThanOrEqual(3);
    expect(result.tags.length).toBeLessThanOrEqual(3);
    for (const code of [...result.reasons, ...result.tags]) expect(code.startsWith('@')).toBe(true);
    expect(new Set(result.reasons).size).toBe(result.reasons.length);
  });

  it('es determinista', () => {
    const texts = ['¿Sabes cuál es el error más común?', FILLER, CLOSE];
    expect(score(texts)).toEqual(score(texts));
  });

  it('la etiqueta "list" aparece solo con dos o más pasos ordinales', () => {
    const list = score([
      'Primero, graba en un cuarto con alfombra gruesa.',
      'Segundo, usa un micrófono cerca de tu boca.',
      CLOSE,
    ]);
    const single = score(['Primero, graba en un cuarto con alfombra gruesa.', FILLER, CLOSE]);
    expect(list.tags).toContain('@list');
    expect(single.tags).not.toContain('@list');
  });
});

describe('styleConfig y referenceSpeechRate', () => {
  it('"auto" no cambia nada; los demás estilos sí cambian los pesos, sin tocar los originales', () => {
    expect(styleConfig('auto')).toEqual(DEFAULT_SCORE_CONFIG);
    const didactic = styleConfig('didactic');
    expect(didactic.weights.density).toBeGreaterThan(DEFAULT_SCORE_CONFIG.weights.density);
    expect(styleConfig('opinion').weights.hook).toBeGreaterThan(DEFAULT_SCORE_CONFIG.weights.hook);
    expect(styleConfig('stories').idealDuration.center).toBeGreaterThan(
      DEFAULT_SCORE_CONFIG.idealDuration.center,
    );
    expect(DEFAULT_SCORE_CONFIG.weights.density).toBe(14);
  });

  it('la velocidad de referencia es la mediana de palabras por segundo de las oraciones largas', () => {
    // A 2 palabras por segundo (la última palabra dura menos que su paso), la tasa medida queda cerca de 2.
    const rate = referenceSpeechRate(sentencesFrom([FILLER, FILLER, CLOSE], { wps: 2 }));
    expect(rate).toBeGreaterThan(1.8);
    expect(rate).toBeLessThan(2.4);
    expect(referenceSpeechRate([])).toBe(2.5);
  });

  it('con el guion de ejemplo, un ritmo típico de habla (1,5 a 4 palabras por segundo)', () => {
    const fixture = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../fixtures/transcript-3min.json'), 'utf8'),
    ) as Transcript;
    const rate = referenceSpeechRate(splitSentences(flattenWords(fixture)));
    expect(rate).toBeGreaterThan(1.5);
    expect(rate).toBeLessThan(4);
  });
});
