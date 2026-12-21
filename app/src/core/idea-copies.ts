// Duplicar una idea y dividirla en dos. Puro: devuelve qué hay que guardar.
//
// Las ideas nuevas son de origen 'manual': las hizo la persona, así que volver a analizar no las borra.

import {
  MIN_CLIP_SECONDS,
  editsToStore,
  endOfWord,
  startOfWord,
  withRange,
  type ClipRange,
} from './clip';
import type { FlatWord } from './sentences';
import type { ClipEdits, Idea } from './types';

/** Tope del título en `.tijo.json`. */
const MAX_TITLE = 300;

/** Una copia con los ajustes que se ven ahora (guardados o no). Conserva el puntaje: es el mismo contenido. */
export function duplicateIdea(
  idea: Idea,
  edits: ClipEdits | undefined,
  copy: { id: string; title: string },
): Idea {
  return {
    ...idea,
    id: copy.id,
    title: copy.title.slice(0, MAX_TITLE),
    edits: edits && editsToStore(idea, edits),
    status: 'new',
    favorite: false,
    origin: 'manual',
  };
}

/** Lo que el puntaje por reglas dice de un tramo cualquiera (ver `describeRange` en ideas.ts). */
export type RangeDescription = Pick<
  Idea,
  'title' | 'hook' | 'why' | 'tags' | 'score' | 'scoreBreakdown'
>;

/**
 * Parte la idea justo antes de la palabra `wordIndex`: la actual se queda con la primera parte y la segunda es una
 * idea nueva, con su propio título y puntaje. Devuelve null si alguna de las dos quedaría demasiado corta.
 */
export function splitIdea(
  idea: Idea,
  edits: ClipEdits,
  wordIndex: number,
  context: {
    words: readonly FlatWord[];
    duration: number;
    id: string;
    describe: (range: ClipRange) => RangeDescription;
  },
): { first: ClipEdits; second: Idea } | null {
  const { words, duration } = context;
  if (wordIndex < 1 || wordIndex >= words.length) return null;
  const first = withRange(edits, { end: endOfWord(words, wordIndex - 1, duration) }, duration);
  const start = startOfWord(words, wordIndex);
  if (!first || first.end >= edits.end || edits.end - start < MIN_CLIP_SECONDS) return null;

  const range = { start, end: edits.end };
  // El gancho escrito a mano es de la primera parte; el encuadre y los subtítulos sirven para las dos.
  const { hookText: _hookText, ...shared } = edits;
  return {
    first,
    second: {
      ...range,
      ...context.describe(range),
      id: context.id,
      projectId: idea.projectId,
      status: 'new',
      origin: 'manual',
      edits: editsToStore(range, { ...shared, ...range }),
    },
  };
}
