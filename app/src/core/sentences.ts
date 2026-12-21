// Oraciones a partir de las palabras con tiempo: se corta por puntuación y por pausas largas.
// No depende de cómo vengan agrupados los segmentos (un cue de SRT casi nunca es una oración).

import type { Transcript, Word } from './types';

export type FlatWord = Word & { segmentId: string };

export type Sentence = {
  index: number;
  start: number;
  end: number;
  text: string;
  words: FlatWord[];
  /** Silencio (s) entre el final de la oración anterior y el inicio de esta. */
  pauseBefore: number;
};

/** Una pausa mayor a esto, con al menos 3 palabras ya dichas, sugiere un corte de oración. */
export const SENTENCE_PAUSE_SECONDS = 0.6;
const MAX_SENTENCE_WORDS = 40;
const TERMINAL = /[.!?…]["')»\]]*$/;

export const hasTerminalPunctuation = (word: string) => TERMINAL.test(word);

/**
 * Puntos suspensivos al final: la frase quedó en el aire ("did you say..."). Whisper los pone cuando la persona
 * duda y sigue, así que no cierran una oración si lo que viene empieza en minúscula, y un clip que termina así
 * está cortado.
 */
const TRAILING = /(\.\.\.|…)["')»\]]*$/;
export const trailsOff = (word: string) => TRAILING.test(word);
const continues = (next: string | undefined) => next !== undefined && /^\p{Ll}/u.test(next);

export function flattenWords(transcript: Transcript): FlatWord[] {
  return transcript.segments.flatMap((segment) =>
    segment.words.map((word) => ({ ...word, segmentId: segment.id })),
  );
}

/** Parte una oración demasiado larga por su mayor pausa interna (sin tocar los primeros y últimos 20%). */
function splitLong(words: FlatWord[]): FlatWord[][] {
  if (words.length <= MAX_SENTENCE_WORDS) return [words];
  const from = Math.floor(words.length * 0.2);
  const to = Math.ceil(words.length * 0.8);
  let best = from;
  let bestGap = -1;
  for (let i = from; i < to; i += 1) {
    const gap = (words[i + 1]?.start ?? 0) - (words[i]?.end ?? 0);
    if (gap > bestGap) {
      bestGap = gap;
      best = i;
    }
  }
  return [...splitLong(words.slice(0, best + 1)), ...splitLong(words.slice(best + 1))];
}

export function splitSentences(
  words: readonly FlatWord[],
  pause = SENTENCE_PAUSE_SECONDS,
): Sentence[] {
  const groups: FlatWord[][] = [];
  let group: FlatWord[] = [];
  words.forEach((word, i) => {
    group.push(word);
    const next = words[i + 1];
    const endsSentence =
      (hasTerminalPunctuation(word.text) && !(trailsOff(word.text) && continues(next?.text))) ||
      (next !== undefined && group.length >= 3 && next.start - word.end > pause) ||
      (next !== undefined && /^[¿¡]/.test(next.text) && !/[,;:]$/.test(word.text));
    if (endsSentence || next === undefined) {
      groups.push(group);
      group = [];
    }
  });

  const sentences: Sentence[] = [];
  for (const piece of groups.flatMap(splitLong)) {
    const first = piece[0];
    const last = piece[piece.length - 1];
    if (!first || !last) continue;
    const previous = sentences[sentences.length - 1];
    sentences.push({
      index: sentences.length,
      start: first.start,
      end: last.end,
      text: piece.map((w) => w.text).join(' '),
      words: piece,
      pauseBefore: previous ? Math.max(0, first.start - previous.end) : 0,
    });
  }
  return sentences;
}
