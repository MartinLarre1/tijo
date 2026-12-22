// Los argumentos de ffmpeg para sacar un clip del video original. Puro.
//
// - "precise": corta en el cuadro exacto, encuadra, dibuja los subtítulos y recodifica (H.264 + AAC).
// - "fast": copia los datos sin recodificar. Sale en segundos, pero sin encuadre ni subtítulos, y arranca en el cuadro
//   clave anterior al corte.

import { OUTPUT_SIZES, type ClipRange } from '../clip';
import { cropRect, type Size } from '../crop';
import { rateOf, type FrameRate } from '../timecode';
import type { ClipEdits, OutputWidth, RenderMode } from '../types';

export type RenderSpec = {
  mode: RenderMode;
  range: ClipRange;
  crop: ClipEdits['crop'];
  /** Tamaño del video original tal como se ve (ya girado, si es de celular). */
  picture: Size;
  fps: FrameRate;
  width: OutputWidth;
};

export type RenderPaths = {
  input: string;
  output: string;
  /** Solo si hay algo que dibujar. */
  subtitles?: string;
  fonts: string;
};

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
const fixed = (value: number) => String(Math.round(value * 1e6) / 1e6);

export function outputSize(ratio: ClipEdits['crop']['ratio'], width: OutputWidth): Size {
  const size = OUTPUT_SIZES[ratio];
  return { width, height: even((size.height * width) / size.width) };
}

/** Recorte en fracciones de la imagen: vale aunque los píxeles no sean cuadrados o el tamaño guardado difiera. */
function cropFilter(picture: Size, crop: ClipEdits['crop']): string {
  const rect = cropRect(picture, crop);
  const part = (name: string, side: 'iw' | 'ih', value: number, total: number) =>
    `${name}=${side}*${fixed(value / total)}`;
  return `crop=${[
    part('w', 'iw', rect.width, picture.width),
    part('h', 'ih', rect.height, picture.height),
    part('x', 'iw', rect.x, picture.width),
    part('y', 'ih', rect.y, picture.height),
  ].join(':')}`;
}

/** Fondo de "ver todo el video": se desenfoca en miniatura (54 px de ancho, como la vista previa) y se amplía. */
const BACKDROP = { width: 54, blur: 0.06, zoom: 1.2, brightness: 0.7 };

export function videoFilter(spec: RenderSpec, subtitles?: { file: string; fonts: string }): string {
  const { width: w, height: h } = outputSize(spec.crop.ratio, spec.width);
  const rate = rateOf(spec.fps);
  const fps = `fps=${rate.ntsc ? `${rate.timebase * 1000}/1001` : rate.timebase}`;
  const finish = [
    ...(subtitles ? [`ass=${subtitles.file}:fontsdir=${subtitles.fonts}`] : []),
    'format=yuv420p',
  ].join(',');

  if (spec.crop.mode !== 'contain')
    return `[0:v:0]${fps},${cropFilter(spec.picture, spec.crop)},scale=${w}:${h},setsar=1,${finish}[v]`;

  const scale = Math.min(w / spec.picture.width, h / spec.picture.height);
  const small = `${BACKDROP.width}:${even((BACKDROP.width * h) / w)}`;
  const dim = ['r', 'g', 'b'].map((c) => `${c}=val*${BACKDROP.brightness}`).join(':');
  return [
    `[0:v:0]${fps},split[a][b]`,
    `[a]${cropFilter(spec.picture, { ...spec.crop, mode: 'center' })},scale=${small},gblur=sigma=${fixed(BACKDROP.width * BACKDROP.blur)},` +
      `format=gbrp,lutrgb=${dim},scale=${even(w * BACKDROP.zoom)}:${even(h * BACKDROP.zoom)},crop=${w}:${h},setsar=1,format=yuv420p[back]`,
    `[b]scale=${even(spec.picture.width * scale)}:${even(spec.picture.height * scale)},setsar=1[front]`,
    `[back][front]overlay=(W-w)/2:(H-h)/2,${finish}[v]`,
  ].join(';');
}

export function renderArgs(spec: RenderSpec, paths: RenderPaths): string[] {
  // `-ss` y `-t` antes de `-i`: ffmpeg salta directo a esa parte del archivo, sin leer lo anterior.
  const input = [
    ...['-ss', fixed(spec.range.start), '-t', fixed(spec.range.end - spec.range.start)],
    ...['-i', paths.input],
  ];
  // Sin metadatos del original: un video de celular puede llevar la ubicación donde se grabó.
  const output = ['-map_metadata', '-1', '-map_chapters', '-1', '-movflags', '+faststart'];

  if (spec.mode === 'fast')
    return [
      ...input,
      ...['-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-avoid_negative_ts', 'make_zero'],
      ...output,
      paths.output,
    ];

  const subtitles = paths.subtitles ? { file: paths.subtitles, fonts: paths.fonts } : undefined;
  return [
    ...input,
    ...['-filter_complex', videoFilter(spec, subtitles), '-map', '[v]', '-map', '0:a:0?'],
    ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-g', String(spec.fps * 2)],
    ...['-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2'],
    ...output,
    paths.output,
  ];
}
