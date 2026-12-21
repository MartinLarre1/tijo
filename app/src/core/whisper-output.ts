// Convierte lo que devuelve el pipeline de Whisper (una lista de palabras con [inicio, fin]) en palabras limpias:
// sin vacíos, con el fin que falta, sin tiempos al revés ni palabras montadas. Los tiempos se redondean al milisegundo.
//
// Tipos propios mínimos (no importa nada de `providers/`): `core/` no depende de las capas de arriba.

export type WhisperWordChunk = { text: string; timestamp: [number, number | null] };
export type TimedWord = { text: string; start: number; end: number };

/** Ninguna palabra dura menos que esto (Whisper a veces da inicio y fin iguales). */
const MIN_WORD_SECONDS = 0.05;
/** Duración que se le da a una palabra sin fin conocido cuando no hay otra después. */
const DEFAULT_LAST_WORD_SECONDS = 0.4;

const round3 = (value: number) => Math.round(value * 1000) / 1000;

/** ¿Es solo puntuación o símbolos (sin letras ni números)? */
const isPunctuationOnly = (text: string) => !/[\p{L}\p{N}]/u.test(text);

/**
 * `shiftSeconds`: los modelos "_timestamped" marcan cada palabra algo DESPUÉS de cuando empieza a sonar (medido
 * con voz sintética: ~0,17 s con `base` y ~0,32 s con `tiny`). Se resta aquí, a inicio y fin, para que cortar en
 * `word.start` no se coma el comienzo de la palabra. Nunca baja de 0.
 */
export function chunksToWords(
  chunks: readonly WhisperWordChunk[],
  duration: number,
  shiftSeconds = 0,
): TimedWord[] {
  const limit = Number.isFinite(duration) && duration > 0 ? duration : Number.POSITIVE_INFINITY;
  const words: TimedWord[] = [];
  const unknownEnd = new Set<TimedWord>();

  for (const chunk of chunks) {
    const text = chunk.text.trim();
    if (text === '') continue;
    const [shiftedStart, shiftedEnd] = chunk.timestamp;
    if (!Number.isFinite(shiftedStart)) continue;
    const rawStart = shiftedStart - shiftSeconds;
    const rawEnd = shiftedEnd === null ? null : Math.max(0, shiftedEnd - shiftSeconds);

    const previous = words.at(-1);
    // Un signo suelto ("." o "¿") pertenece a la palabra de al lado, no es una palabra con tiempo propio.
    if (isPunctuationOnly(text) && previous) {
      previous.text += text;
      continue;
    }

    const start = Math.min(Math.max(0, rawStart), limit);
    const word: TimedWord = {
      text,
      start,
      end: rawEnd !== null && Number.isFinite(rawEnd) ? Math.min(rawEnd, limit) : start,
    };
    if (rawEnd === null || !Number.isFinite(rawEnd)) unknownEnd.add(word);
    words.push(word);
  }

  words.forEach((word, index) => {
    const next = words[index + 1];
    if (unknownEnd.has(word)) {
      word.end = next ? next.start : Math.min(limit, word.start + DEFAULT_LAST_WORD_SECONDS);
    }
    if (word.end < word.start + MIN_WORD_SECONDS) {
      word.end = Math.min(limit, word.start + MIN_WORD_SECONDS);
    }
    // Las palabras no se montan: si la siguiente empieza antes de que esta acabe, esta termina ahí.
    if (next && next.start < word.end) {
      word.end = Math.max(word.start + MIN_WORD_SECONDS, next.start);
    }
  });

  // Si la siguiente empieza antes que esta (no debería), se corrige para que los inicios nunca retrocedan.
  for (let i = 1; i < words.length; i += 1) {
    const word = words[i];
    const before = words[i - 1];
    if (word && before && word.start < before.start) {
      word.start = before.start;
      word.end = Math.max(word.end, word.start + MIN_WORD_SECONDS);
    }
  }

  return words.map((word) => ({
    text: word.text,
    start: round3(word.start),
    end: round3(word.end),
  }));
}
