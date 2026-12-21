// Subtítulos de un clip a partir de las palabras con tiempo. Puro. Lo usa la vista previa del editor y lo usarán los
// exportadores de la Fase 6 (con sus propios límites: un .srt lleva hasta 2 líneas de ~42 caracteres) y el render de
// la Fase 8, para que el texto y los tiempos sean los mismos en todas partes.
//
// Las correcciones de texto se guardan POR PALABRA (`textOverrides`: índice de la palabra en la transcripción ->
// texto nuevo; vacío = no se muestra), no por subtítulo: mover el inicio del clip o cambiar el tamaño de letra
// reagrupa los subtítulos, y así una corrección nunca cae en el sitio equivocado.

import { clipWords, type ClipRange } from './clip';
import { hasTerminalPunctuation, SENTENCE_PAUSE_SECONDS, type FlatWord } from './sentences';
import type { ClipEdits } from './types';

type Captions = ClipEdits['captions'];
export type TextOverrides = Record<string, string>;

/** `index` es la posición de la palabra en la transcripción completa. */
export type CaptionWord = { index: number; text: string; start: number; end: number };

/** Lo que se ve en pantalla de una sola vez. */
export type CaptionCue = {
  start: number;
  end: number;
  lines: CaptionWord[][];
  /** Menor que 1 si una palabra sola no cabe a lo ancho: hay que achicar la letra de este subtítulo. */
  scale: number;
};

/**
 * Unidad de edición: un subtítulo tal como sale de la transcripción. Se agrupa con el texto ORIGINAL, así corregir
 * uno no cambia los demás; si el texto corregido ya no cabe, el bloque se muestra en varios `cues`.
 */
export type CaptionBlock = {
  first: number;
  last: number;
  start: number;
  original: string;
  text: string;
  cues: CaptionCue[];
};

export type CaptionLayout = { maxChars: number; maxLines: number };

/** Ancho útil para el texto dentro del cuadro de 1080 (90 %). */
const TEXT_WIDTH = 972;
/** Ancho medio de una letra de DM Sans Bold respecto a su tamaño (con margen); en mayúsculas es mayor. */
const CHAR_WIDTH = 0.56;
const UPPERCASE_CHAR_WIDTH = 0.7;

/** Cuántos caracteres caben por línea según el tamaño y el estilo (el karaoke va en mayúsculas). */
export function captionLayout(captions: Pick<Captions, 'style' | 'fontSize' | 'lines'>) {
  const charWidth = captions.style === 'karaoke' ? UPPERCASE_CHAR_WIDTH : CHAR_WIDTH;
  const maxChars = Math.max(6, Math.floor(TEXT_WIDTH / (captions.fontSize * charWidth)));
  return { maxChars, maxLines: captions.lines } satisfies CaptionLayout;
}

const textOf = (words: readonly { text: string }[]) => words.map((word) => word.text).join(' ');

/**
 * Reparte palabras en subtítulos y líneas. Un subtítulo se cierra cuando se llena, al terminar una oración o en una
 * pausa.
 */
function layOut(words: readonly CaptionWord[], layout: CaptionLayout): CaptionWord[][][] {
  const cues: CaptionWord[][][] = [];
  let lines: CaptionWord[][] = [];
  let previous: CaptionWord | undefined;
  for (const word of words) {
    const line = lines[lines.length - 1];
    const breaks =
      previous !== undefined &&
      (hasTerminalPunctuation(previous.text) || word.start - previous.end > SENTENCE_PAUSE_SECONDS);
    const fits = line && textOf(line).length + 1 + word.text.length <= layout.maxChars;
    if (!breaks && line && fits) {
      line.push(word);
    } else if (!breaks && line && lines.length < layout.maxLines) {
      lines.push([word]);
    } else {
      lines = [[word]];
      cues.push(lines);
    }
    previous = word;
  }
  return cues;
}

/** Aplica las correcciones a un bloque. Una palabra cambiada por varias reparte su tiempo entre ellas. */
function applyOverrides(words: readonly CaptionWord[], overrides: TextOverrides): CaptionWord[] {
  const out: CaptionWord[] = [];
  for (const word of words) {
    const override = overrides[String(word.index)];
    if (override === undefined) {
      out.push(word);
      continue;
    }
    const tokens = override.split(/\s+/).filter(Boolean);
    const previous = out[out.length - 1];
    // Palabra quitada: la anterior se queda en pantalla durante su tiempo.
    if (tokens.length === 0 && previous) {
      out[out.length - 1] = { ...previous, end: Math.max(previous.end, word.end) };
    }
    const letters = tokens.reduce((sum, token) => sum + token.length, 0);
    let clock = word.start;
    for (const token of tokens) {
      const end = clock + ((word.end - word.start) * token.length) / letters;
      out.push({ index: word.index, text: token, start: clock, end });
      clock = end;
    }
  }
  return out;
}

/** Un subtítulo dura al menos esto si hay sitio antes del siguiente (menos no da tiempo a leerlo). */
const MIN_CUE_SECONDS = 1;
/** Si el siguiente empieza enseguida, este se queda hasta entonces (evita un parpadeo entre los dos). */
const BRIDGE_SECONDS = 0.4;

/** Los subtítulos de un tramo, con tiempos del video original y sin salirse del tramo. */
export function buildCaptions(
  words: readonly FlatWord[],
  range: ClipRange,
  layout: CaptionLayout,
  overrides: TextOverrides = {},
): CaptionBlock[] {
  const { first, last } = clipWords(words, range);
  const inClip = words.slice(first, last + 1).map((word, offset): CaptionWord => {
    const start = Math.max(range.start, word.start);
    return {
      index: first + offset,
      text: word.text,
      start,
      end: Math.max(start, Math.min(range.end, word.end)),
    };
  });

  const blocks = layOut(inClip, layout).map((lines): CaptionBlock => {
    const original = lines.flat();
    const edited = applyOverrides(original, overrides);
    const cues = layOut(edited, layout).map((cueLines): CaptionCue => {
      const cueWords = cueLines.flat();
      const longest = Math.max(...cueLines.map((line) => textOf(line).length));
      return {
        start: cueWords[0]?.start ?? 0,
        end: cueWords[cueWords.length - 1]?.end ?? 0,
        lines: cueLines,
        scale: Math.min(1, layout.maxChars / longest),
      };
    });
    return {
      first: original[0]?.index ?? 0,
      last: original[original.length - 1]?.index ?? 0,
      start: original[0]?.start ?? 0,
      original: textOf(original),
      text: textOf(edited),
      cues,
    };
  });

  const cues = blocks.flatMap((block) => block.cues);
  cues.forEach((cue, i) => {
    const limit = cues[i + 1]?.start ?? range.end;
    const readable = Math.max(cue.end, cue.start + MIN_CUE_SECONDS);
    cue.end = limit - cue.end <= BRIDGE_SECONDS ? limit : Math.min(limit, readable);
  });
  return blocks;
}

/** El subtítulo que se ve en `time`, o undefined. `cues` va en orden. */
export const cueAt = (cues: readonly CaptionCue[], time: number): CaptionCue | undefined =>
  cues.find((cue) => time >= cue.start && time < cue.end);

/** Parejas [i, j] de elementos iguales de `a` y `b`, en orden (subsecuencia común más larga). */
function commonPairs(a: readonly string[], b: readonly string[]): [number, number][] {
  const width = b.length + 1;
  const lengths = new Uint16Array((a.length + 1) * width);
  const at = (i: number, j: number) => lengths[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lengths[i * width + j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) pairs.push([i++, j++]);
    else if (at(i + 1, j) >= at(i, j + 1)) i += 1;
    else j += 1;
  }
  return pairs;
}

/**
 * La persona reescribió un bloque: reparte el texto nuevo entre sus palabras. Las que no cambiaron conservan su
 * tiempo; las cambiadas toman el de las que reemplazan. Devuelve todas las correcciones del clip (undefined si no
 * queda ninguna).
 */
export function editBlockText(
  words: readonly FlatWord[],
  block: Pick<CaptionBlock, 'first' | 'last'>,
  text: string,
  current: TextOverrides = {},
): TextOverrides | undefined {
  const originals = words.slice(block.first, block.last + 1).map((word) => word.text);
  const typed = text.split(/\s+/).filter(Boolean);
  const result: string[][] = originals.map(() => []);

  // Tramos entre palabras iguales: las originales [i0, i1) pasan a ser las escritas [j0, j1).
  const pairs = commonPairs(originals, typed);
  let i0 = 0;
  let j0 = 0;
  for (const [i1, j1] of [...pairs, [originals.length, typed.length] as [number, number]]) {
    const removed = i1 - i0;
    const added = typed.slice(j0, j1);
    if (removed > 0) {
      const cut = (k: number) => Math.ceil((k * added.length) / removed);
      for (let k = 0; k < removed; k += 1) result[i0 + k]?.push(...added.slice(cut(k), cut(k + 1)));
    } else {
      // Texto añadido sin reemplazar nada: va con la palabra anterior (o con la primera, si está al principio).
      result[Math.max(0, i0 - 1)]?.push(...added);
    }
    if (i1 < originals.length) result[i1]?.push(originals[i1] ?? '');
    i0 = i1 + 1;
    j0 = j1 + 1;
  }

  const next: TextOverrides = { ...current };
  originals.forEach((original, k) => {
    const key = String(block.first + k);
    const value = result[k]?.join(' ') ?? '';
    if (value === original) delete next[key];
    else next[key] = value;
  });
  return Object.keys(next).length > 0 ? next : undefined;
}
