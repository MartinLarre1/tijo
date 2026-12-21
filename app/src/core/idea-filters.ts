// Filtros, orden y búsqueda de la lista de ideas, y ayudas de presentación (extracto con palabras clave).
// Puro: la interfaz solo pinta lo que esto devuelve.

import { clipRange } from './clip';
import { isDiscarded, isFavorite, isSelected } from './idea-actions';
import { bare, fold, isContentWord, type Lang } from './language';
import type { FlatWord } from './sentences';
import type { Idea } from './types';

export type SortKey = 'score' | 'order' | 'duration';
export type StatusFilter = 'active' | 'all' | 'favorites' | 'selected' | 'discarded';

export type IdeaFilter = {
  sort: SortKey;
  status: StatusFilter;
  /** Código de etiqueta (con prefijo "@") o null para todas. */
  tag: string | null;
  query: string;
};

/** Por defecto se ven todas las ideas menos las descartadas, de mejor a peor puntaje. */
export const DEFAULT_FILTER: IdeaFilter = { sort: 'score', status: 'active', tag: null, query: '' };

/** Palabras de la transcripción que caen dentro de [start, end]. `words` debe venir ordenada por tiempo. */
export function wordsInRange(words: readonly FlatWord[], start: number, end: number): FlatWord[] {
  let lo = 0;
  let hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((words[mid]?.end ?? 0) <= start) lo = mid + 1;
    else hi = mid;
  }
  const out: FlatWord[] = [];
  for (let i = lo; i < words.length; i += 1) {
    const word = words[i];
    if (!word || word.start >= end) break;
    out.push(word);
  }
  return out;
}

/** Texto de una idea: las palabras de la transcripción dentro de su tramo (con los ajustes de edición si los hay). */
export function ideaText(idea: Idea, words: readonly FlatWord[]): string {
  const { start, end } = clipRange(idea);
  return wordsInRange(words, start, end)
    .map((w) => w.text)
    .join(' ');
}

const isActive = (idea: Idea) => !isDiscarded(idea);

export function filterIdeas(
  ideas: readonly Idea[],
  filter: IdeaFilter,
  textOf: (idea: Idea) => string,
): Idea[] {
  const tokens = fold(filter.query).split(/\s+/).filter(Boolean);
  const kept = ideas.filter((idea) => {
    switch (filter.status) {
      case 'active':
        if (!isActive(idea)) return false;
        break;
      case 'favorites':
        if (!isFavorite(idea) || !isActive(idea)) return false;
        break;
      case 'selected':
        if (!isSelected(idea)) return false;
        break;
      case 'discarded':
        if (!isDiscarded(idea)) return false;
        break;
      case 'all':
        break;
    }
    if (filter.tag !== null && !idea.tags.includes(filter.tag)) return false;
    if (tokens.length > 0) {
      const haystack = fold(`${idea.title} ${idea.hook} ${textOf(idea)}`);
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    return true;
  });

  const startOf = (idea: Idea) => clipRange(idea).start;
  const lengthOf = (idea: Idea) => clipRange(idea).end - startOf(idea);
  const bySort: Record<SortKey, (a: Idea, b: Idea) => number> = {
    score: (a, b) => b.score - a.score || startOf(a) - startOf(b),
    order: (a, b) => startOf(a) - startOf(b),
    duration: (a, b) => lengthOf(b) - lengthOf(a) || startOf(a) - startOf(b),
  };
  return [...kept].sort(bySort[filter.sort]);
}

/** Etiquetas que aparecen en alguna idea (para el selector), sin repetir. */
export function availableTags(ideas: readonly Idea[]): string[] {
  return [...new Set(ideas.flatMap((idea) => idea.tags))].sort();
}

/** La idea con mejor puntaje entre las que no están descartadas (la que lleva el acento esmeralda). */
export function bestIdeaId(ideas: readonly Idea[]): string | undefined {
  let best: Idea | undefined;
  for (const idea of ideas) {
    if (isActive(idea) && (!best || idea.score > best.score)) best = idea;
  }
  return best?.id;
}

/** Id de la idea que está `delta` posiciones después (o antes) de `currentId` en la lista visible. */
export function stepActiveId(
  visible: readonly Idea[],
  currentId: string | null,
  delta: 1 | -1,
): string | null {
  if (visible.length === 0) return null;
  const index = visible.findIndex((idea) => idea.id === currentId);
  if (index === -1) return (delta === 1 ? visible[0] : visible[visible.length - 1])?.id ?? null;
  const next = Math.min(visible.length - 1, Math.max(0, index + delta));
  return visible[next]?.id ?? null;
}

// ---------- Extracto con palabras clave ----------

/** Cuántas veces aparece cada palabra con contenido en toda la transcripción (para ponderar lo "poco común"). */
export function corpusCounts(words: readonly FlatWord[], lang: Lang): Map<string, number> {
  const counts = new Map<string, number>();
  for (const word of words) {
    const w = bare(word.text);
    if (w.length >= 5 && isContentWord(lang, w)) counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return counts;
}

/** Hasta `max` palabras clave de un texto: las que más se repiten en él y menos en el resto del video. */
export function keywordsFor(
  text: string,
  lang: Lang,
  corpus: ReadonlyMap<string, number>,
  max = 4,
): string[] {
  const local = new Map<string, number>();
  for (const raw of text.split(/\s+/)) {
    const w = bare(raw);
    if (w.length >= 5 && isContentWord(lang, w)) local.set(w, (local.get(w) ?? 0) + 1);
  }
  const total = [...corpus.values()].reduce((a, b) => a + b, 0) || 1;
  return [...local.entries()]
    .map(([word, tf]) => ({ word, weight: tf * Math.log(1 + total / (corpus.get(word) ?? 1)) }))
    .sort(
      (a, b) =>
        b.weight - a.weight || b.word.length - a.word.length || a.word.localeCompare(b.word),
    )
    .slice(0, max)
    .map((entry) => entry.word);
}

export type TextPart = { text: string; mark: boolean };

/** Las palabras de una búsqueda, ya plegadas (sin tildes ni mayúsculas). */
export function queryTokens(query: string): string[] {
  return fold(query).split(/\s+/).filter(Boolean);
}

/**
 * Parte un texto en trozos y marca los que coinciden con una palabra clave (palabra completa) o contienen una
 * palabra de la búsqueda (`tokens`). Todo se compara sin tildes ni mayúsculas.
 */
export function highlightParts(
  text: string,
  keywords: readonly string[],
  tokens: readonly string[] = [],
): TextPart[] {
  const wanted = new Set(keywords);
  // Un token vacío coincidiría con cualquier palabra (`includes('')`).
  const needles = tokens.filter((token) => token !== '');
  const parts: TextPart[] = [];
  for (const piece of text.split(/(\s+)/)) {
    if (piece === '') continue;
    const plain = bare(piece);
    const mark =
      wanted.has(plain) || (plain !== '' && needles.some((token) => plain.includes(token)));
    const last = parts[parts.length - 1];
    if (last && last.mark === mark) last.text += piece;
    else parts.push({ text: piece, mark });
  }
  return parts;
}

/** Recorta un texto a ~`max` caracteres en límite de palabra, con "…" si se cortó. */
export function excerpt(text: string, max = 220): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(40, cut.lastIndexOf(' ')))}…`;
}

/** ¿Dos textos dicen lo mismo, sin contar mayúsculas, tildes ni puntuación? */
export function sameText(a: string, b: string): boolean {
  const plain = (text: string) =>
    fold(text)
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  return plain(a) === plain(b);
}

/** Palabras que se muestran antes de la primera coincidencia para dar contexto. */
const CONTEXT_WORDS = 6;

/**
 * Como `excerpt`, pero con una búsqueda activa el extracto arranca unas palabras antes de la primera
 * coincidencia, así quien busca ve por qué esa idea es un resultado y no solo el principio del clip.
 */
export function excerptFor(text: string, tokens: readonly string[], max = 220): string {
  if (tokens.length === 0 || text.length <= max) return excerpt(text, max);
  const words = text.split(/\s+/);
  const hit = words.findIndex((word) => {
    const plain = bare(word);
    return tokens.some((token) => plain.includes(token));
  });
  const first = Math.max(0, hit - CONTEXT_WORDS);
  if (hit < 0 || first === 0) return excerpt(text, max);
  return `…${excerpt(words.slice(first).join(' '), max)}`;
}
