// Cómo se trocea un audio para Whisper, que solo "oye" 30 segundos de una vez.
//
// Cada ventana dura 30 s y se pisa 5 s con la anterior y 5 s con la siguiente: esos 5 s son CONTEXTO (así una
// palabra cortada en el borde de una ventana sale entera en la vecina). De cada ventana solo se conserva su
// "núcleo" (los 20 s del medio); los núcleos se suceden sin huecos ni solapes. Es la misma regla que se usa
// entre los bloques de 5 minutos, a otra escala.

export const WINDOW_SECONDS = 30;
export const CONTEXT_SECONDS = 5;
/** Cuánto avanza una ventana respecto a la anterior. */
export const HOP_SECONDS = WINDOW_SECONDS - 2 * CONTEXT_SECONDS;

export type AsrWindow = {
  index: number;
  /** Tramo de audio que se le da a Whisper. */
  start: number;
  end: number;
  /** Tramo del que se conservan las palabras. */
  coreStart: number;
  coreEnd: number;
  isLast: boolean;
};

export function planWindows(duration: number): AsrWindow[] {
  if (!(duration > 0)) return [];
  const windows: AsrWindow[] = [];
  for (let index = 0; ; index += 1) {
    const start = index * HOP_SECONDS;
    const isLast = start + WINDOW_SECONDS >= duration;
    windows.push({
      index,
      start,
      end: Math.min(start + WINDOW_SECONDS, duration),
      coreStart: index === 0 ? 0 : start + CONTEXT_SECONDS,
      coreEnd: isLast ? duration : start + WINDOW_SECONDS - CONTEXT_SECONDS,
      isLast,
    });
    if (isLast) return windows;
  }
}

/** Las palabras cuyo punto medio cae en el núcleo de la ventana (tiempos en el mismo eje que la ventana). */
export function wordsInCore<T extends { start: number; end: number }>(
  words: readonly T[],
  window: Pick<AsrWindow, 'coreStart' | 'coreEnd' | 'isLast'>,
): T[] {
  return words.filter((word) => {
    const middle = (word.start + word.end) / 2;
    return (
      middle >= window.coreStart &&
      (middle < window.coreEnd || (window.isLast && middle <= window.coreEnd))
    );
  });
}
