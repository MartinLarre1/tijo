// Deshacer y rehacer, como datos: no sabe qué guarda. Puro.

export type History<T> = {
  past: readonly T[];
  present: T;
  future: readonly T[];
  /** Último gesto: los cambios seguidos del mismo gesto (arrastrar, mover un deslizador) son UN solo paso. */
  gesture: { key: string; at: number } | null;
};

const MAX_STEPS = 200;
/** Dos cambios del mismo control separados por menos de esto cuentan como uno. */
const SAME_GESTURE_MS = 1000;

export const startHistory = <T>(present: T): History<T> => ({
  past: [],
  present,
  future: [],
  gesture: null,
});

/**
 * Añade un cambio. `key` identifica el gesto ("fontSize", "drag-3"...): si coincide con el anterior y es reciente, el
 * cambio se suma a ese paso en vez de crear otro. Un cambio nuevo borra lo que se podía rehacer.
 */
export function commit<T>(history: History<T>, next: T, key: string | null, now: number) {
  if (Object.is(next, history.present)) return history;
  const { gesture } = history;
  const continues =
    key !== null && gesture !== null && gesture.key === key && now - gesture.at < SAME_GESTURE_MS;
  return {
    past: continues ? history.past : [...history.past, history.present].slice(-MAX_STEPS),
    present: next,
    future: [],
    gesture: key === null ? null : { key, at: now },
  } satisfies History<T>;
}

export function undo<T>(history: History<T>): History<T> {
  const previous = history.past[history.past.length - 1];
  if (previous === undefined) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    gesture: null,
  };
}

export function redo<T>(history: History<T>): History<T> {
  const next = history.future[0];
  if (next === undefined) return history;
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
    gesture: null,
  };
}
