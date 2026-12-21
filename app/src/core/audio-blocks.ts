// Cómo se reparte el audio de un video en bloques para procesarlo sin cargarlo entero en memoria.
//
// Cada bloque tiene un "núcleo" (el tramo que le toca) y se lee con un poco de margen a cada lado (el solape):
// así una palabra que cae justo en el corte aparece completa en un bloque. Al juntar las transcripciones se usa
// SOLO el núcleo de cada bloque (ver `transcript-merge.ts`), y los núcleos no se tocan ni se montan.

/** Duración del núcleo de cada bloque (bloques de 5 minutos). */
export const BLOCK_SECONDS = 300;
/** Segundos de audio compartidos entre dos bloques seguidos (1 s extra a cada lado del corte). */
export const BLOCK_OVERLAP_SECONDS = 2;
/** Un último bloque más corto que esto se pega al anterior (no vale la pena cargar un modelo para 3 s). */
const MIN_TAIL_SECONDS = 10;

export type AudioBlock = {
  index: number;
  /** Tramo que le corresponde a este bloque (los núcleos se suceden sin huecos ni solapes). */
  coreStart: number;
  coreEnd: number;
  /** Tramo que se lee de verdad: el núcleo más el margen (limitado al principio y al final del video). */
  start: number;
  end: number;
};

export function planBlocks(
  duration: number,
  blockSeconds: number = BLOCK_SECONDS,
  overlapSeconds: number = BLOCK_OVERLAP_SECONDS,
): AudioBlock[] {
  if (!(duration > 0) || !(blockSeconds > 0)) return [];
  let count = Math.ceil(duration / blockSeconds);
  if (count > 1 && duration - (count - 1) * blockSeconds < MIN_TAIL_SECONDS) count -= 1;

  const margin = overlapSeconds / 2;
  const blocks: AudioBlock[] = [];
  for (let index = 0; index < count; index += 1) {
    const coreStart = index * blockSeconds;
    const coreEnd = index === count - 1 ? duration : (index + 1) * blockSeconds;
    blocks.push({
      index,
      coreStart,
      coreEnd,
      start: Math.max(0, coreStart - margin),
      end: Math.min(duration, coreEnd + margin),
    });
  }
  return blocks;
}
