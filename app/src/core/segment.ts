// Candidatos a Short: ventanas de oraciones consecutivas cuya duración cae dentro del rango pedido.
// Determinista y sin IA. Cada ventana empieza donde empieza una oración y termina donde termina otra.

import { endsCut, isClosingPhrase, startsMidIdea, type Lang } from './language';
import { hasTerminalPunctuation, trailsOff, type Sentence } from './sentences';

export type Candidate = {
  /** Índices (inclusivos) de la primera y la última oración. */
  first: number;
  last: number;
  start: number;
  end: number;
  duration: number;
  sentences: Sentence[];
  /** Empieza a media idea: arranca con una conjunción o un pronombre sin antecedente ("y", "eso"...). */
  startsMidIdea: boolean;
  /** Termina cortado: sin puntuación final, o en una preposición/conjunción. */
  endsCut: boolean;
  /** Silencio (s) antes de empezar. El inicio del video cuenta como un corte limpio (Infinity). */
  pauseBefore: number;
  /** Silencio (s) después de terminar. El final del video cuenta como un corte limpio (Infinity). */
  pauseAfter: number;
};

export type LengthRange = { minLen: number; maxLen: number };

/** Una transcripción más corta que esto no produce candidatos (no hay un Short posible). */
export const MIN_USEFUL_SECONDS = 5;
const DANGLING_WORDS = 4;
const DANGLING_PAUSE_SECONDS = 0.4;

export function makeCandidate(
  sentences: readonly Sentence[],
  first: number,
  last: number,
  lang: Lang,
): Candidate | null {
  const head = sentences[first];
  const tail = sentences[last];
  if (!head || !tail) return null;
  const lastWord = tail.words[tail.words.length - 1]?.text ?? '';
  const pauseAfter = sentences[last + 1]?.pauseBefore ?? Infinity;
  // Unas pocas palabras sueltas al final, dichas de corrido con lo que sigue ("Did you say?" + respuesta), son el
  // arranque de otra cosa y no un cierre, salvo que sean una frase de conclusión.
  const dangling =
    last > first &&
    tail.words.length <= DANGLING_WORDS &&
    pauseAfter < DANGLING_PAUSE_SECONDS &&
    !isClosingPhrase(lang, tail.text);
  return {
    first,
    last,
    start: head.start,
    end: tail.end,
    duration: tail.end - head.start,
    sentences: sentences.slice(first, last + 1),
    startsMidIdea: startsMidIdea(
      lang,
      head.words.slice(0, 2).map((w) => w.text),
    ),
    endsCut:
      endsCut(lang, lastWord, hasTerminalPunctuation(lastWord)) || trailsOff(lastWord) || dangling,
    pauseBefore: first === 0 ? Infinity : head.pauseBefore,
    pauseAfter,
  };
}

export function buildCandidates(
  sentences: readonly Sentence[],
  lang: Lang,
  range: LengthRange,
): Candidate[] {
  const out: Candidate[] = [];
  for (let i = 0; i < sentences.length; i += 1) {
    const head = sentences[i];
    if (!head) continue;
    for (let j = i; j < sentences.length; j += 1) {
      const tail = sentences[j];
      if (!tail) break;
      const duration = tail.end - head.start;
      if (duration > range.maxLen) break;
      if (duration >= range.minLen) {
        const candidate = makeCandidate(sentences, i, j, lang);
        if (candidate) out.push(candidate);
      }
    }
  }
  // Una transcripción más corta que el mínimo pedido: se ofrece completa como único candidato.
  const last = sentences.length - 1;
  const whole = out.length === 0 && last >= 0 ? makeCandidate(sentences, 0, last, lang) : null;
  if (whole && whole.duration >= MIN_USEFUL_SECONDS && whole.duration <= range.maxLen)
    out.push(whole);
  return out;
}

/** Cuánto se solapan dos tramos, como fracción del más corto (0 = nada, 1 = uno contiene al otro). */
export function overlapRatio(
  a: { start: number; end: number },
  b: { start: number; end: number },
): number {
  const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  if (overlap <= 0) return 0;
  const shortest = Math.min(a.end - a.start, b.end - b.start);
  return shortest > 0 ? overlap / shortest : 0;
}

/**
 * Elige de mayor a menor puntaje descartando lo que se solape más de `maxOverlap` con algo ya elegido
 * (o con los tramos de `reserved`). Devuelve como mucho `limit` elementos.
 */
export function selectNonOverlapping<T extends { start: number; end: number; score: number }>(
  scored: readonly T[],
  limit: number,
  reserved: readonly { start: number; end: number }[] = [],
  maxOverlap = 0.5,
): T[] {
  const chosen: T[] = [];
  for (const item of [...scored].sort((a, b) => b.score - a.score || a.start - b.start)) {
    if (chosen.length >= limit) break;
    const clashes = [...reserved, ...chosen].some(
      (other) => overlapRatio(item, other) > maxOverlap,
    );
    if (!clashes) chosen.push(item);
  }
  return chosen;
}
