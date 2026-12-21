// La onda de audio que se dibuja en el editor. Puro: junta los trozos guardados y saca los picos por columna.

import { planBlocks, type AudioBlock } from './audio-blocks';
import type { ClipRange } from './clip';

/** Un tramo de audio mono en memoria. */
export type AudioRegion = { start: number; sampleRate: number; pcm: Int16Array };

/** Qué bloques guardados hacen falta para cubrir un tramo. */
export function blocksForRange(
  meta: { duration: number; blockSeconds: number; overlapSeconds: number },
  range: ClipRange,
): AudioBlock[] {
  return planBlocks(meta.duration, meta.blockSeconds, meta.overlapSeconds).filter(
    (block) => block.coreEnd > range.start && block.coreStart < range.end,
  );
}

/**
 * Copia de cada bloque solo su núcleo (los bloques comparten 2 s en cada corte) al lugar que le toca. Lo que falte
 * queda en silencio.
 */
export function stitchBlocks(
  range: ClipRange,
  blocks: readonly { block: AudioBlock; pcm: Int16Array }[],
  sampleRate: number,
): AudioRegion {
  const pcm = new Int16Array(Math.max(0, Math.round((range.end - range.start) * sampleRate)));
  for (const { block, pcm: source } of blocks) {
    const from = Math.max(range.start, block.coreStart);
    const to = Math.min(range.end, block.coreEnd);
    if (to <= from) continue;
    const sourceFrom = Math.round((from - block.start) * sampleRate);
    const target = Math.round((from - range.start) * sampleRate);
    const length = Math.min(Math.round((to - from) * sampleRate), pcm.length - target);
    pcm.set(source.subarray(sourceFrom, sourceFrom + length), target);
  }
  return { start: range.start, sampleRate, pcm };
}

/** Volumen máximo (0 a 1) de cada una de las `columns` columnas en que se parte [range.start, range.end). */
export function peaks(region: AudioRegion, range: ClipRange, columns: number): Float32Array {
  const out = new Float32Array(columns);
  const perColumn = ((range.end - range.start) * region.sampleRate) / columns;
  const origin = (range.start - region.start) * region.sampleRate;
  for (let column = 0; column < columns; column += 1) {
    const from = Math.max(0, Math.floor(origin + column * perColumn));
    const to = Math.min(region.pcm.length, Math.floor(origin + (column + 1) * perColumn));
    let peak = 0;
    for (let i = from; i < to; i += 1) {
      const value = Math.abs(region.pcm[i] ?? 0);
      if (value > peak) peak = value;
    }
    out[column] = peak / 32768;
  }
  return out;
}

/** Con menos volumen que esto no se amplía más: si no, el ruido de fondo de un silencio parecería voz. */
const MIN_FULL_SCALE = 0.05;

/**
 * Trazo SVG de la onda, simétrico, en un lienzo de `peaks.length` × 100. Se amplía para que lo más fuerte del tramo
 * llene el alto: una grabación bajita se ve igual de bien.
 */
export function waveformPath(values: Float32Array): string {
  if (values.length === 0) return '';
  const full = Math.max(MIN_FULL_SCALE, ...values);
  const height = (value: number) => Math.max(0.5, (value / full) * 48);
  const top: string[] = [];
  const bottom: string[] = [];
  values.forEach((value, x) => {
    top.push(`${x},${(50 - height(value)).toFixed(1)}`);
    bottom.push(`${x},${(50 + height(value)).toFixed(1)}`);
  });
  return `M${top.join('L')}L${bottom.reverse().join('L')}Z`;
}
