// De las palabras sueltas de cada bloque de audio a una `Transcript` completa ("Corrige deriva de
// tiempos entre bloques y une palabras partidas. Normaliza puntuación y mayúsculas sin alterar los tiempos").
//
// Es todo lógica pura: la prueban transcripciones de ejemplo, no el navegador.

import { bare } from './language';
import type { Segment, Transcript, Word } from './types';
import { wordsInCore } from './whisper-windows';

export type TimedWord = { text: string; start: number; end: number };

/** Las palabras de un bloque (tiempos en el eje del video) y el tramo que le toca. */
export type BlockWords = {
  coreStart: number;
  coreEnd: number;
  isLast: boolean;
  words: readonly TimedWord[];
};

const MIN_WORD_SECONDS = 0.05;
/** La misma palabra vista desde dos bloques (una en el solape) no puede distar más que esto. */
const DUPLICATE_WINDOW_SECONDS = 0.6;

const key = (word: TimedWord) => bare(word.text);

/**
 * Junta los bloques. De cada uno solo cuentan las palabras de su núcleo (la parte del solape se descarta, porque
 * ya la tradujo el bloque vecino con más contexto). Como los tiempos de una misma palabra pueden diferir unas
 * décimas entre dos bloques, una palabra puede caer del lado "equivocado" en los dos; se detecta y se quita la copia.
 */
export function mergeBlocks(blocks: readonly BlockWords[]): TimedWord[] {
  const ordered = [...blocks].sort((a, b) => a.coreStart - b.coreStart);
  const merged: TimedWord[] = [];
  for (const block of ordered) {
    for (const word of wordsInCore(block.words, block)) {
      const last = merged.at(-1);
      if (
        last &&
        key(last) !== '' &&
        key(last) === key(word) &&
        Math.abs(word.start - last.start) < DUPLICATE_WINDOW_SECONDS
      ) {
        last.end = Math.max(last.end, word.end);
        continue;
      }
      merged.push({ ...word });
    }
  }

  // Una palabra no puede empezar antes que la anterior ni montarse sobre ella: se ajusta sin tocar los inicios.
  merged.sort((a, b) => a.start - b.start);
  merged.forEach((word, index) => {
    const next = merged[index + 1];
    if (next && next.start < word.end)
      word.end = Math.max(word.start + MIN_WORD_SECONDS, next.start);
  });
  return merged;
}

// ---------- Limpieza del texto (no toca los tiempos de lo que se queda) ----------

/** "[Música]", "(aplausos)", "♪", ">>": marcas de sonido, no habla. */
const NOISE = /^(?:[[(][^\])]*[\])]|[♪♫♬♩]+|>>+|\*[^*]*\*)$/u;
/** Créditos que Whisper inventa en los silencios (aprendidos de subtítulos de internet); no los dice nadie. */
const HALLUCINATED_CREDIT = /amara\.org|subt[ií]tulos? (?:realizados? )?por|subtitles? by/i;
/** Cuántas veces seguidas se repite una palabra antes de considerarlo un bucle del modelo. */
const LOOP_RUN = 6;

export function cleanWords(words: readonly TimedWord[]): TimedWord[] {
  const kept: TimedWord[] = [];
  for (const word of words) {
    const text = word.text.replace(/\s+/g, ' ').trim();
    if (text === '' || NOISE.test(text) || HALLUCINATED_CREDIT.test(text)) continue;
    kept.push({ ...word, text });
  }

  // Un bucle ("gracias gracias gracias ... " x 30) es un fallo conocido de Whisper: se deja una sola palabra.
  const result: TimedWord[] = [];
  let run = 0;
  for (const word of kept) {
    const previous = result.at(-1);
    const same = previous !== undefined && key(previous) !== '' && key(previous) === key(word);
    run = same ? run + 1 : 1;
    if (run === LOOP_RUN) {
      // Se retira lo repetido que ya se había aceptado (LOOP_RUN - 1 copias) y se conserva una.
      const keep = result.length - (LOOP_RUN - 1);
      const first = result[keep];
      result.length = keep;
      if (first) result.push({ ...first, end: word.end });
      continue;
    }
    if (run > LOOP_RUN) {
      const last = result.at(-1);
      if (last) last.end = Math.max(last.end, word.end);
      continue;
    }
    result.push(word);
  }
  return result;
}

// ---------- Frases ----------

const SENTENCE_END = /[.!?…]["')\]»”]*$/u;
/** Una pausa más larga que esto corta la frase aunque no haya punto. */
const SEGMENT_GAP_SECONDS = 0.8;
const SEGMENT_MAX_SECONDS = 12;
const SEGMENT_MAX_WORDS = 30;

export type BuildTranscriptOptions = {
  words: readonly TimedWord[];
  language: string;
  duration: number;
  provider: string;
  createdAt: string;
};

/** Agrupa las palabras en frases (por puntuación, pausas y largo) y arma la transcripción. */
export function buildTranscript(options: BuildTranscriptOptions): Transcript {
  const segments: Segment[] = [];
  let current: Word[] = [];
  const flush = () => {
    const first = current[0];
    const last = current.at(-1);
    if (!first || !last) return;
    segments.push({
      id: `s${segments.length + 1}`,
      start: first.start,
      end: last.end,
      text: current.map((word) => word.text).join(' '),
      words: current,
    });
    current = [];
  };

  for (const word of options.words) {
    const previous = current.at(-1);
    if (previous) {
      const gap = word.start - previous.end;
      const first = current[0];
      if (
        gap > SEGMENT_GAP_SECONDS ||
        word.end - (first?.start ?? word.start) > SEGMENT_MAX_SECONDS ||
        current.length >= SEGMENT_MAX_WORDS ||
        SENTENCE_END.test(previous.text)
      ) {
        flush();
      }
    }
    current.push({ text: word.text, start: word.start, end: word.end });
  }
  flush();

  return {
    language: options.language,
    duration: options.duration,
    segments,
    provider: options.provider,
    createdAt: options.createdAt,
  };
}
