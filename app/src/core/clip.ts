// El recorte y los ajustes de un clip (`ClipEdits`). Puro: sin React ni DOM.
//
// `Idea.start`/`Idea.end` son la propuesta original y no cambian nunca; lo que la persona ajusta vive en
// `Idea.edits`. TODO el que necesite saber de dónde a dónde va una idea usa `clipRange` (la lista, el
// reproductor, los exportadores), así un ajuste se refleja en todas partes. El significado de cada campo está en
// docs/FORMATO_PROYECTO.md ("Ediciones de clip").

import type { FlatWord } from './sentences';
import type { ClipEdits, Idea } from './types';

export type ClipRange = { start: number; end: number };

/** Un clip más corto que esto no sirve para nada (y rompería la vista previa). */
export const MIN_CLIP_SECONDS = 1;
/** Cuánto dura en pantalla el gancho opcional del principio. */
export const HOOK_SECONDS = 3;

/** Tamaño de salida de cada formato. `fontSize` se mide sobre este ancho (siempre 1080). */
export const OUTPUT_SIZES: Record<
  ClipEdits['crop']['ratio'],
  { readonly width: number; readonly height: number }
> = {
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
};

export const FONT_SIZE = { min: 36, max: 140 } as const;
/** Tamaño de letra de partida de cada estilo. */
export const STYLE_FONT_SIZE: Record<ClipEdits['captions']['style'], number> = {
  clean: 64,
  highlight: 72,
  karaoke: 100,
};

/** De dónde a dónde va una idea: lo que ajustó la persona o, si no tocó nada, la propuesta original. */
export const clipRange = (idea: Pick<Idea, 'start' | 'end' | 'edits'>): ClipRange => ({
  start: idea.edits?.start ?? idea.start,
  end: idea.edits?.end ?? idea.end,
});

/** ¿La persona movió el inicio o el final? (Entonces el puntaje y las razones describen el tramo original.) */
export function isTrimmed(idea: Pick<Idea, 'start' | 'end' | 'edits'>): boolean {
  const { start, end } = clipRange(idea);
  return Math.abs(start - idea.start) > 0.05 || Math.abs(end - idea.end) > 0.05;
}

export function defaultEdits(idea: Pick<Idea, 'start' | 'end'>): ClipEdits {
  return {
    start: idea.start,
    end: idea.end,
    crop: { mode: 'center', x: 0.5, ratio: '9:16' },
    captions: {
      style: 'highlight',
      fontSize: STYLE_FONT_SIZE.highlight,
      position: 0.75,
      lines: 2,
    },
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
/** Milisegundos enteros: evita que 12.340000000000002 cuente como un cambio. */
const toMs = (seconds: number) => Math.round(seconds * 1000) / 1000;

/** Deja unas ediciones (de la base o de un archivo importado) dentro de límites válidos. */
export function normalizeEdits(edits: ClipEdits, duration: number): ClipEdits {
  const limit = duration > 0 ? duration : Infinity;
  const start = clamp(edits.start, 0, Math.max(0, limit - MIN_CLIP_SECONDS));
  return {
    ...edits,
    start,
    end: clamp(edits.end, start + MIN_CLIP_SECONDS, Math.max(start + MIN_CLIP_SECONDS, limit)),
    crop: { ...edits.crop, x: clamp(edits.crop.x, 0, 1) },
    captions: {
      ...edits.captions,
      fontSize: clamp(Math.round(edits.captions.fontSize), FONT_SIZE.min, FONT_SIZE.max),
      position: clamp(edits.captions.position, 0, 1),
    },
  };
}

/** Las ediciones con las que se abre el editor. No se guardan hasta que la persona cambie algo y guarde. */
export const editsOf = (idea: Idea, duration: number): ClipEdits =>
  normalizeEdits(idea.edits ?? defaultEdits(idea), duration);

/** ¿Dicen lo mismo dos ediciones? (Sin importar el orden de las claves ni un `x` que no se usa.) */
export function sameEdits(a: ClipEdits, b: ClipEdits): boolean {
  const plain = (e: ClipEdits) =>
    JSON.stringify([
      toMs(e.start),
      toMs(e.end),
      e.crop.mode,
      e.crop.ratio,
      e.crop.mode === 'manual' ? e.crop.x : null,
      e.captions.style,
      e.captions.fontSize,
      e.captions.position,
      e.captions.lines,
      Object.entries(e.captions.textOverrides ?? {}).sort(([x], [y]) => Number(x) - Number(y)),
      e.hookText ?? null,
    ]);
  return plain(a) === plain(b);
}

/** Lo que se guarda en la idea: nada si las ediciones son las de partida (así la idea sigue "sin tocar"). */
export const editsToStore = (idea: Pick<Idea, 'start' | 'end'>, edits: ClipEdits) =>
  sameEdits(edits, defaultEdits(idea)) ? undefined : edits;

/** Cambia el tramo, sin salirse del video. Devuelve null si quedaría demasiado corto o al revés. */
export function withRange(
  edits: ClipEdits,
  range: Partial<ClipRange>,
  duration: number,
): ClipEdits | null {
  const limit = duration > 0 ? duration : Infinity;
  const start = toMs(clamp(range.start ?? edits.start, 0, limit));
  const end = toMs(clamp(range.end ?? edits.end, 0, limit));
  return end - start < MIN_CLIP_SECONDS ? null : { ...edits, start, end };
}

/** Cambia el estilo de subtítulos y, si la persona no eligió un tamaño propio, también el tamaño. */
export function withCaptionStyle(
  edits: ClipEdits,
  style: ClipEdits['captions']['style'],
): ClipEdits {
  const { captions } = edits;
  const usesDefaultSize = captions.fontSize === STYLE_FONT_SIZE[captions.style];
  return {
    ...edits,
    captions: {
      ...captions,
      style,
      fontSize: usesDefaultSize ? STYLE_FONT_SIZE[style] : captions.fontSize,
    },
  };
}

// ---------- Ajustar a límites de palabra ----------

/** Aire que se deja antes de una palabra y después de otra, si hay silencio: así el corte no se come el sonido. */
const START_PAD_SECONDS = 0.08;
const END_PAD_SECONDS = 0.15;

/** Dónde empieza un clip que arranca en la palabra `index`. Nunca invade la palabra anterior. */
export function startOfWord(words: readonly FlatWord[], index: number): number {
  const word = words[index];
  if (!word) return 0;
  const silence = Math.max(0, word.start - (words[index - 1]?.end ?? 0));
  return toMs(Math.max(0, word.start - Math.min(START_PAD_SECONDS, silence / 2)));
}

/** Dónde termina un clip que acaba en la palabra `index`. Nunca invade la palabra siguiente. */
export function endOfWord(words: readonly FlatWord[], index: number, duration: number): number {
  const word = words[index];
  if (!word) return duration;
  const silence = Math.max(0, (words[index + 1]?.start ?? duration) - word.end);
  return toMs(word.end + Math.min(END_PAD_SECONDS, silence / 2));
}

/** Un video no siempre se detiene en el instante exacto que se le pide: margen para no caer una palabra antes. */
const SEEK_TOLERANCE_SECONDS = 0.03;

/** Índice de la palabra que suena en `time` (o la última que sonó). -1 si todavía no empezó ninguna. */
export function wordIndexAt(words: readonly FlatWord[], time: number): number {
  let low = 0;
  let high = words.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((words[middle]?.start ?? Infinity) <= time + SEEK_TOLERANCE_SECONDS) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** De los índices dados, el que queda más cerca de `time` según `edgeOf`. */
function nearest(indices: number[], time: number, edgeOf: (index: number) => number): number {
  return indices.reduce((best, index) =>
    Math.abs(edgeOf(index) - time) < Math.abs(edgeOf(best) - time) ? index : best,
  );
}

/** Palabra cuyo comienzo está más cerca de `time`. */
export function nearestStartWord(words: readonly FlatWord[], time: number): number {
  const at = Math.max(0, wordIndexAt(words, time));
  return nearest([at, Math.min(words.length - 1, at + 1)], time, (i) => startOfWord(words, i));
}

/** Palabra cuyo final está más cerca de `time`. */
export function nearestEndWord(words: readonly FlatWord[], time: number, duration: number): number {
  const at = Math.max(0, wordIndexAt(words, time));
  return nearest([at, Math.max(0, at - 1)], time, (i) => endOfWord(words, i, duration));
}

/**
 * Primera y última palabra de un tramo. Una palabra partida por el corte cuenta si más de la mitad quedó dentro.
 * Si no hay ninguna, `last` es menor que `first`.
 */
export function clipWords(
  words: readonly FlatWord[],
  range: ClipRange,
): { first: number; last: number } {
  const firstFrom = (time: number) => {
    let low = 0;
    let high = words.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const word = words[middle];
      if (word && (word.start + word.end) / 2 < time) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  return { first: firstFrom(range.start), last: firstFrom(range.end) - 1 };
}
