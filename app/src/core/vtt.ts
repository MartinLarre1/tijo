// Subtítulos WebVTT a partir de los segmentos de una transcripción. Hoy alimentan la pista de subtítulos del
// reproductor de la vista previa; la exportación de subtítulos (Fase 6) puede reutilizar estas funciones.

import type { Segment } from './types';

const pad = (n: number, size = 2) => String(n).padStart(size, '0');

/** 3725.5 -> "01:02:05.500". */
export function vttTimestamp(seconds: number): string {
  const total = Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) * 1000));
  const ms = total % 1000;
  const s = Math.floor(total / 1000) % 60;
  const m = Math.floor(total / 60000) % 60;
  const h = Math.floor(total / 3600000);
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms, 3)}`;
}

const escapeCueText = (text: string) =>
  text
    .replace(/-->/g, '->') // una flecha dentro del texto se leería como una línea de tiempo
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Un cue por segmento. El final de cada cue se recorta para no pisar al siguiente (varios navegadores
 * muestran dos líneas a la vez si se solapan) y se omiten los cues sin duración o sin texto.
 */
export function segmentsToVtt(segments: readonly Segment[]): string {
  const lines = ['WEBVTT', ''];
  segments.forEach((segment, index) => {
    const next = segments[index + 1];
    const end = next ? Math.min(segment.end, next.start) : segment.end;
    const text = escapeCueText(segment.text);
    if (end <= segment.start || text === '') return;
    lines.push(`${vttTimestamp(segment.start)} --> ${vttTimestamp(end)}`, text, '');
  });
  return lines.join('\n');
}
