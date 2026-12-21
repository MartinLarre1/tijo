// Puntaje heurístico (modo sin IA). Cada criterio vale entre 0 y 1; el puntaje final es el promedio
// ponderado, llevado a 0-100, con un descuento si el clip empieza a media idea o termina cortado.
// Los criterios que no se pueden calcular (por ejemplo, la energía de audio antes de la Fase 4) no
// cuentan: su peso se reparte entre los demás. Las razones que se muestran salen SOLO de criterios reales.

import { asCode, type ReasonCode, type TagCode } from './reasons';
import {
  countBackReferences,
  countFillers,
  countNumbers,
  isClosingPhrase,
  isContentWord,
  isHookPhrase,
  isQuestion,
  isWeakHookPhrase,
  startsWithOrdinal,
  type Lang,
} from './language';
import type { Candidate } from './segment';
import type { Sentence } from './sentences';
import type { IdeaStyle } from './types';

export type Criterion =
  | 'hook'
  | 'density'
  | 'closing'
  | 'boundary'
  | 'pace'
  | 'pauses'
  | 'fillers'
  | 'energy'
  | 'autonomy'
  | 'duration';

export type ScoreConfig = {
  /**
   * Peso de cada criterio (se normalizan entre los que sí se pueden calcular).
   * hook: la primera frase engancha (pregunta, afirmación fuerte, cifra, contraste).
   * density: densidad de información (palabras con contenido, cifras, nombres propios).
   * closing: el final cierra bien (una frase de conclusión o una pregunta retórica).
   * boundary: el clip empieza y termina en una pausa natural (un cambio de tema, y un corte limpio al editar).
   * pace: ritmo del habla cercano al normal de este mismo video.
   * pauses: pocas pausas largas dentro del clip.
   * fillers: pocas muletillas ("eh", "o sea", "como que") por cada 100 palabras.
   * energy: picos de volumen respecto al resto del video (llega con la extracción de audio, Fase 4).
   * autonomy: el clip se entiende sin contexto (no empieza con un pronombre suelto ni remite a "lo de antes").
   * duration: dura lo que suele funcionar (curva suave centrada en `idealDuration.center`).
   */
  weights: Record<Criterion, number>;
  /** Una pausa mayor a esto (s) dentro del clip cuenta como "pausa larga". */
  longPauseSeconds: number;
  /** Muletillas por 100 palabras a partir de las cuales el criterio vale 0. */
  fillersZeroAt: number;
  /** Pausas largas a partir de las cuales el criterio vale 0. */
  pausesZeroAt: number;
  /** Silencio (s) en un borde del clip: con `from` vale 0 y con `to` o más vale 1. */
  boundaryPause: { from: number; to: number };
  idealDuration: { center: number; width: number };
  /** Multiplicadores del puntaje final (1 = sin descuento). */
  startPenalty: number;
  endPenalty: number;
};

export const DEFAULT_SCORE_CONFIG: ScoreConfig = {
  weights: {
    hook: 22,
    density: 14,
    closing: 12,
    boundary: 10,
    pace: 8,
    pauses: 8,
    fillers: 8,
    energy: 10,
    autonomy: 12,
    duration: 6,
  },
  longPauseSeconds: 1.5,
  fillersZeroAt: 6,
  pausesZeroAt: 3,
  boundaryPause: { from: 0.2, to: 0.8 },
  idealDuration: { center: 38, width: 22 },
  startPenalty: 0.8,
  endPenalty: 0.85,
};

/** Ajusta los pesos según el estilo pedido. 'auto' no cambia nada. */
export function styleConfig(
  style: IdeaStyle,
  base: ScoreConfig = DEFAULT_SCORE_CONFIG,
): ScoreConfig {
  const w = { ...base.weights };
  let ideal = base.idealDuration;
  if (style === 'didactic') {
    w.density *= 1.5;
    w.closing *= 1.2;
  } else if (style === 'fun') {
    w.hook *= 1.3;
    w.pace *= 1.4;
  } else if (style === 'opinion') {
    w.hook *= 1.5;
    w.closing *= 1.2;
  } else if (style === 'stories') {
    w.pauses *= 0.5;
    w.pace *= 0.7;
    ideal = { center: 45, width: 25 };
  }
  return { ...base, weights: w, idealDuration: ideal };
}

export type ScoreContext = {
  lang: Lang;
  /** Palabras por segundo típicas de ESTE video (ver `referenceSpeechRate`). */
  referenceRate: number;
  /** Energía relativa (0-1) del audio entre dos instantes, o null si no hay datos. */
  energy?: (start: number, end: number) => number | null;
  config: ScoreConfig;
};

export type ScoredCandidate = {
  candidate: Candidate;
  start: number;
  end: number;
  score: number;
  breakdown: Record<string, number>;
  reasons: string[];
  tags: string[];
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const scale = (x: number, lo: number, hi: number) => clamp01((x - lo) / (hi - lo));
const round2 = (x: number) => Math.round(x * 100) / 100;

const wordsOf = (sentences: readonly Sentence[]) => sentences.flatMap((s) => s.words);

/** Mediana de palabras por segundo de las oraciones con al menos 4 palabras. */
export function referenceSpeechRate(sentences: readonly Sentence[]): number {
  const rates = sentences
    .filter((s) => s.words.length >= 4 && s.end > s.start)
    .map((s) => s.words.length / (s.end - s.start))
    .sort((a, b) => a - b);
  if (rates.length === 0) return 2.5;
  return rates[Math.floor(rates.length / 2)] ?? 2.5;
}

type HookKind = 'claim' | 'question' | 'number' | 'none';

function hookValue(first: Sentence, lang: Lang): { value: number; kind: HookKind } {
  if (isHookPhrase(lang, first.text)) return { value: 1, kind: 'claim' };
  if (isQuestion(first.text)) return { value: 0.9, kind: 'question' };
  if (countNumbers(first.text) > 0) return { value: 0.7, kind: 'number' };
  if (isWeakHookPhrase(lang, first.text)) return { value: 0.5, kind: 'none' };
  return { value: 0.2, kind: 'none' };
}

type ClosingKind = 'conclusion' | 'question' | 'none';

function closingValue(
  last: Sentence,
  lang: Lang,
  cut: boolean,
): { value: number; kind: ClosingKind } {
  if (cut) return { value: 0, kind: 'none' };
  if (isClosingPhrase(lang, last.text)) return { value: 1, kind: 'conclusion' };
  if (isQuestion(last.text)) return { value: 0.6, kind: 'question' };
  // Una última frase corta es una señal débil de remate (muchas veces es solo el arranque del tema siguiente).
  if (last.words.length <= 10) return { value: 0.45, kind: 'none' };
  return { value: 0.25, kind: 'none' };
}

export function scoreCandidate(candidate: Candidate, ctx: ScoreContext): ScoredCandidate {
  const { lang, config } = ctx;
  const words = wordsOf(candidate.sentences);
  const text = candidate.sentences.map((s) => s.text).join(' ');
  const wordCount = Math.max(1, words.length);
  const first = candidate.sentences[0];
  const last = candidate.sentences[candidate.sentences.length - 1];
  if (!first || !last) {
    return {
      candidate,
      start: candidate.start,
      end: candidate.end,
      score: 0,
      breakdown: {},
      reasons: [],
      tags: [],
    };
  }

  const hook = hookValue(first, lang);
  const closing = closingValue(last, lang, candidate.endsCut);

  const contentRatio = words.filter((w) => isContentWord(lang, w.text)).length / wordCount;
  const numbers = countNumbers(text);
  const properNouns = candidate.sentences.reduce(
    (sum, s) =>
      sum +
      s.words.slice(1).filter((w) => /^\p{Lu}\p{Ll}/u.test(w.text.replace(/^[¿¡"'(]+/, ''))).length,
    0,
  );
  const density = clamp01(
    0.6 * scale(contentRatio, 0.4, 0.75) +
      0.2 * clamp01(numbers / 3) +
      0.2 * clamp01(properNouns / 4),
  );

  const { from, to } = config.boundaryPause;
  const edge = (pause: number) => scale(pause, from, to);
  const boundary = (edge(candidate.pauseBefore) + edge(candidate.pauseAfter)) / 2;

  const rate = wordCount / Math.max(0.1, candidate.duration);
  const pace = clamp01(1 - Math.abs(rate - ctx.referenceRate) / (0.5 * ctx.referenceRate));

  let longPauses = 0;
  for (let i = 1; i < words.length; i += 1) {
    if ((words[i]?.start ?? 0) - (words[i - 1]?.end ?? 0) > config.longPauseSeconds)
      longPauses += 1;
  }
  const pauses = clamp01(1 - longPauses / config.pausesZeroAt);

  const fillersPer100 = (countFillers(lang, text) / wordCount) * 100;
  const fillers = clamp01(1 - fillersPer100 / config.fillersZeroAt);

  const energyRaw = ctx.energy?.(candidate.start, candidate.end) ?? null;
  const energy = energyRaw === null ? null : clamp01((energyRaw - 0.3) / 0.5);

  const backRefs = Math.min(2, countBackReferences(lang, text));
  // Un paso de lista ("Segundo, ...") suelto depende un poco de la introducción que quedó fuera.
  const listStep = startsWithOrdinal(first.text) ? 0.15 : 0;
  const autonomy = clamp01(1 - (candidate.startsMidIdea ? 0.4 : 0) - 0.3 * backRefs - listStep);

  const { center, width } = config.idealDuration;
  const duration = Math.exp(-(((candidate.duration - center) / width) ** 2));

  const values: Record<Criterion, number | null> = {
    hook: hook.value,
    density,
    closing: closing.value,
    boundary,
    pace,
    pauses,
    fillers,
    energy,
    autonomy,
    duration,
  };

  let numerator = 0;
  let denominator = 0;
  for (const key of Object.keys(values) as Criterion[]) {
    const value = values[key];
    if (value === null) continue;
    numerator += config.weights[key] * value;
    denominator += config.weights[key];
  }
  const startFactor = candidate.startsMidIdea ? config.startPenalty : 1;
  const endFactor = candidate.endsCut ? config.endPenalty : 1;
  const score = Math.round(
    clamp01((denominator > 0 ? numerator / denominator : 0) * startFactor * endFactor) * 100,
  );

  // Razones: solo criterios que de verdad se cumplen. Se muestran las 3 más informativas, en un orden fijo:
  // lo que distingue a ESTE clip (gancho, cifras, cierre) va antes que lo que casi cualquier clip limpio
  // cumple (autonomía, habla limpia, duración), para que la lista diga algo útil.
  const found: ReasonCode[] = [];
  if (hook.value >= 0.7 && hook.kind !== 'none') found.push(`hook.${hook.kind}`);
  if (numbers >= 2) found.push('number.concrete');
  if (density >= 0.65) found.push('density.high');
  if (closing.value >= 0.6 && closing.kind !== 'none') found.push(`closing.${closing.kind}`);
  if (boundary >= 0.9) found.push('boundary.clean');
  if (pace >= 0.85) found.push('pace.steady');
  if (autonomy >= 0.95) found.push('autonomy.standalone');
  if (fillers >= 0.9 && pauses >= 0.9) found.push('speech.clean');
  if (duration >= 0.85) found.push('duration.ideal');
  const reasons = found.slice(0, 3).map(asCode);

  const tags: TagCode[] = [];
  if (hook.kind === 'question') tags.push('question');
  if (hook.kind === 'claim') tags.push('claim');
  if (numbers >= 2 || hook.kind === 'number') tags.push('number');
  if (closing.kind === 'conclusion') tags.push('conclusion');
  if (candidate.sentences.filter((s) => startsWithOrdinal(s.text)).length >= 2) tags.push('list');

  const breakdown: Record<string, number> = {};
  for (const key of Object.keys(values) as Criterion[]) {
    const value = values[key];
    if (value !== null) breakdown[key] = round2(value);
  }
  breakdown.startPenalty = startFactor;
  breakdown.endPenalty = endFactor;

  return {
    candidate,
    start: candidate.start,
    end: candidate.end,
    score,
    breakdown,
    reasons,
    tags: [...new Set(tags)].slice(0, 3).map(asCode),
  };
}
