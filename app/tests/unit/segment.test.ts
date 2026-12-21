import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildCandidates,
  overlapRatio,
  selectNonOverlapping,
  MIN_USEFUL_SECONDS,
} from '../../src/core/segment';
import { flattenWords, splitSentences } from '../../src/core/sentences';
import type { Transcript } from '../../src/core/types';
import { sentencesFrom } from '../helpers/builders';

const fixture = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../fixtures/transcript-3min.json'), 'utf8'),
) as Transcript;
const sentences = splitSentences(flattenWords(fixture));

describe('buildCandidates', () => {
  it('todas las ventanas respetan el rango de duración y empiezan/terminan en límites de oración', () => {
    const candidates = buildCandidates(sentences, 'es', { minLen: 20, maxLen: 60 });
    expect(candidates.length).toBeGreaterThan(50);
    for (const c of candidates) {
      expect(c.duration).toBeGreaterThanOrEqual(20);
      expect(c.duration).toBeLessThanOrEqual(60);
      expect(c.start).toBe(sentences[c.first]?.start);
      expect(c.end).toBe(sentences[c.last]?.end);
      expect(c.sentences).toHaveLength(c.last - c.first + 1);
    }
  });

  it('un rango más estrecho produce menos candidatos, y ninguno fuera de él', () => {
    const wide = buildCandidates(sentences, 'es', { minLen: 20, maxLen: 60 });
    const narrow = buildCandidates(sentences, 'es', { minLen: 30, maxLen: 40 });
    expect(narrow.length).toBeLessThan(wide.length);
    expect(narrow.every((c) => c.duration >= 30 && c.duration <= 40)).toBe(true);
  });

  it('marca los arranques a media idea y los finales cortados', () => {
    const list = sentencesFrom([
      'Y por eso el audio importa muchísimo para todo lo que grabas en casa.',
      'Un micrófono decente cambia todo el resultado final.',
      'Pero hay otro detalle que casi nadie revisa antes de grabar un video',
    ]);
    const candidates = buildCandidates(list, 'es', { minLen: 1, maxLen: 60 });
    const first = candidates.find((c) => c.first === 0);
    const lastOne = candidates.find((c) => c.last === 2);
    const middle = candidates.find((c) => c.first === 1 && c.last === 1);
    expect(first?.startsMidIdea).toBe(true);
    expect(middle?.startsMidIdea).toBe(false);
    expect(lastOne?.endsCut).toBe(true);
    expect(middle?.endsCut).toBe(false);
  });

  it('un tramo que termina en puntos suspensivos cuenta como cortado', () => {
    const trailing = sentencesFrom([
      'This is the first full sentence about microphones.',
      'And then he said, did you say...',
      'Anyway, the second idea is about lights.',
    ]);
    const candidates = buildCandidates(trailing, 'en', { minLen: 1, maxLen: 60 });
    const endsOn = (last: number) => candidates.filter((c) => c.last === last);
    expect(endsOn(1).length).toBeGreaterThan(0);
    expect(endsOn(1).every((c) => c.endsCut)).toBe(true);
    expect(endsOn(2).every((c) => !c.endsCut)).toBe(true);
  });

  it('unas pocas palabras sueltas al final, sin pausa antes de lo que sigue, cuentan como cortado', () => {
    // sentencesFrom deja 0,4 s entre oraciones; con pausas de 0,1 s la respuesta sigue de corrido.
    const tight = sentencesFrom(
      [
        'This is the first full sentence about microphones and audio.',
        'Did you say?',
        'Yes, forty dollars is enough for a good one.',
      ],
      { gap: 0.1 },
    );
    const candidates = buildCandidates(tight, 'en', { minLen: 1, maxLen: 60 });
    const pick = (first: number, last: number) =>
      candidates.find((c) => c.first === first && c.last === last);
    expect(pick(0, 1)?.endsCut).toBe(true);
    expect(pick(0, 2)?.endsCut).toBe(false);
    // Sola, la pregunta sí es un clip entero.
    expect(pick(1, 1)?.endsCut).toBe(false);
  });

  it('si la transcripción entera es más corta que el mínimo, se ofrece completa', () => {
    const short = sentencesFrom([
      'Una frase corta pero completa que dura unos segundos y se entiende sin ningún contexto adicional.',
    ]);
    expect((short[0]?.end ?? 0) - (short[0]?.start ?? 0)).toBeGreaterThan(MIN_USEFUL_SECONDS);
    const candidates = buildCandidates(short, 'es', { minLen: 20, maxLen: 60 });
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.first).toBe(0);
  });

  it('si es demasiado corta para ser un Short (menos de 5 s), no hay candidatos', () => {
    const tiny = sentencesFrom(['Hola amigos.']);
    expect((tiny[0]?.end ?? 0) - (tiny[0]?.start ?? 0)).toBeLessThan(MIN_USEFUL_SECONDS);
    expect(buildCandidates(tiny, 'es', { minLen: 20, maxLen: 60 })).toEqual([]);
  });

  it('sin oraciones, sin candidatos', () => {
    expect(buildCandidates([], 'es', { minLen: 20, maxLen: 60 })).toEqual([]);
  });
});

describe('overlapRatio y selectNonOverlapping', () => {
  it('mide el solape como fracción del tramo más corto', () => {
    expect(overlapRatio({ start: 0, end: 10 }, { start: 20, end: 30 })).toBe(0);
    expect(overlapRatio({ start: 0, end: 10 }, { start: 5, end: 15 })).toBe(0.5);
    expect(overlapRatio({ start: 0, end: 100 }, { start: 10, end: 20 })).toBe(1);
    expect(overlapRatio({ start: 0, end: 10 }, { start: 10, end: 20 })).toBe(0);
  });

  const item = (start: number, end: number, score: number) => ({ start, end, score });

  it('elige de mayor a menor puntaje y descarta lo que se solapa más de la mitad', () => {
    const chosen = selectNonOverlapping(
      [item(0, 30, 70), item(10, 40, 90), item(60, 90, 50), item(25, 55, 60)],
      10,
    );
    // El de 90 gana; el de 70 se solapa 2/3 con él y cae; el de 60 (25-55) solapa 15/30 = 0,5: se mantiene.
    expect(chosen.map((c) => c.score)).toEqual([90, 60, 50]);
  });

  it('respeta el límite y los tramos reservados', () => {
    const items = [item(0, 30, 90), item(100, 130, 80), item(200, 230, 70)];
    expect(selectNonOverlapping(items, 2).map((c) => c.score)).toEqual([90, 80]);
    expect(selectNonOverlapping(items, 10, [{ start: 0, end: 30 }]).map((c) => c.score)).toEqual([
      80, 70,
    ]);
  });

  it('con puntajes iguales desempata por orden en el video (determinista)', () => {
    const chosen = selectNonOverlapping([item(100, 130, 50), item(0, 30, 50)], 2);
    expect(chosen.map((c) => c.start)).toEqual([0, 100]);
  });
});
