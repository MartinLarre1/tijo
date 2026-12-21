// Encuadre: qué rectángulo del video original se ve en el clip vertical. Puro. Lo usa la vista previa del editor y
// lo usarán los exportadores (escala y centro en el XML, recorte en el MP4), así lo que se ve es lo que sale.
//
// `crop.x` es el CENTRO del encuadre como fracción del ancho del video (0 = borde izquierdo, 1 = derecho). Se
// guarda el centro, y no "cuánto se corrió", para que al cambiar de 9:16 a 1:1 la persona siga en cuadro.

import { OUTPUT_SIZES } from './clip';
import type { ClipEdits } from './types';

export type Size = { width: number; height: number };
export type Rect = { x: number; y: number; width: number; height: number };
type Crop = ClipEdits['crop'];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const aspectOf = (ratio: Crop['ratio']) => OUTPUT_SIZES[ratio].width / OUTPUT_SIZES[ratio].height;

/**
 * El rectángulo más grande con la forma pedida que cabe en el video, en píxeles del original y sin salirse. Si el
 * video ya es más angosto que el formato (un vertical llevado a 1:1), usa todo el ancho y centra en vertical.
 * En modo "contener" no hay recorte: se ve el video entero.
 */
export function cropRect(source: Size, crop: Crop): Rect {
  if (crop.mode === 'contain') return { x: 0, y: 0, ...source };
  const aspect = aspectOf(crop.ratio);
  if (source.width / source.height <= aspect) {
    const height = source.width / aspect;
    return { x: 0, y: (source.height - height) / 2, width: source.width, height };
  }
  const width = source.height * aspect;
  const center = crop.mode === 'manual' ? crop.x : 0.5;
  return {
    x: clamp(center * source.width - width / 2, 0, source.width - width),
    y: 0,
    width,
    height: source.height,
  };
}

/** Entre qué valores de `x` se puede mover el encuadre, o null si no hay hacia dónde (el video ya es angosto). */
export function cropTravel(
  source: Size,
  ratio: Crop['ratio'],
): { min: number; max: number } | null {
  const half = (source.height * aspectOf(ratio)) / source.width / 2;
  return half < 0.499 ? { min: half, max: 1 - half } : null;
}

/** Pone el encuadre en `x` (centro), sin salirse del video. Exactamente en el medio vuelve a ser "centrado". */
export function moveCrop(crop: Crop, source: Size, x: number): Crop {
  const travel = cropTravel(source, crop.ratio);
  if (!travel) return crop;
  const next = Math.round(clamp(x, travel.min, travel.max) * 1000) / 1000;
  return next === 0.5 ? { ...crop, mode: 'center', x: 0.5 } : { ...crop, mode: 'manual', x: next };
}

/**
 * Arrastrar la imagen dentro del marco: `deltaFrames` es cuánto se movió el puntero, en anchos del marco. Llevar la
 * imagen a la derecha muestra lo que hay a la izquierda, así que el centro del encuadre se mueve al revés.
 */
export function panCrop(crop: Crop, source: Size, deltaFrames: number): Crop {
  if (crop.mode === 'contain') return crop;
  const rect = cropRect(source, crop);
  const center = (rect.x + rect.width / 2) / source.width;
  return moveCrop(crop, source, center - (deltaFrames * rect.width) / source.width);
}
