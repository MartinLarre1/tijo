// Subtítulos SRT y WebVTT de cada clip. Puro.
//
// - Mismos subtítulos que el editor (`buildCaptions`, con las correcciones de texto), pero repartidos como pide un
//   archivo de subtítulos: hasta 2 líneas de unos 42 caracteres y al menos 1 s en pantalla cuando hay sitio.
// - El tiempo cuenta desde el primer cuadro del clip TAL COMO QUEDA en la línea de tiempo, es decir, incluyendo los
//   handles. Así el SRT se puede soltar sobre el clip exportado sin moverlo.
// - El gancho (texto fijo arriba) no va: es un título, no lo que se dice.

import { buildCaptions, type CaptionCue } from '../captions';
import { clipRange } from '../clip';
import { framesToSeconds, type Rate } from '../timecode';
import type { FlatWord } from '../sentences';
import type { PlannedClip, PlannedSequence } from './plan';

export const SUBTITLE_LAYOUT = { maxChars: 42, maxLines: 2 } as const;

export type TimedCue = { start: number; end: number; lines: string[] };

const pad = (n: number, size = 2) => String(n).padStart(size, '0');

/** 3725.5 -> "01:02:05,500" (SRT) o "01:02:05.500" (VTT). */
export function subtitleTimestamp(seconds: number, separator: ',' | '.'): string {
  const total = Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) * 1000));
  const ms = total % 1000;
  const s = Math.floor(total / 1000) % 60;
  const m = Math.floor(total / 60000) % 60;
  const h = Math.floor(total / 3600000);
  return `${pad(h)}:${pad(m)}:${pad(s)}${separator}${pad(ms, 3)}`;
}

const lineText = (cue: CaptionCue) =>
  cue.lines.map((line) =>
    line
      .map((word) => word.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );

/** Los subtítulos de un clip, con el tiempo contado desde `offset` segundos de la línea de tiempo. */
export function clipCues(
  words: readonly FlatWord[],
  clip: PlannedClip,
  rate: Rate,
  offset = 0,
): TimedCue[] {
  const zero = framesToSeconds(clip.srcIn, rate);
  const blocks = buildCaptions(
    words,
    clipRange(clip.idea),
    SUBTITLE_LAYOUT,
    clip.edits.captions.textOverrides,
  );
  return blocks
    .flatMap((block) => block.cues)
    .map((cue) => ({
      start: cue.start - zero + offset,
      end: cue.end - zero + offset,
      lines: lineText(cue).filter((line) => line !== ''),
    }))
    .filter((cue) => cue.lines.length > 0 && cue.end > cue.start);
}

/** Todos los subtítulos de una secuencia, cada clip desplazado a donde cae. */
export function sequenceCues(
  words: readonly FlatWord[],
  sequence: PlannedSequence,
  rate: Rate,
): TimedCue[] {
  return sequence.items.flatMap((item) =>
    clipCues(words, item.clip, rate, framesToSeconds(item.recIn, rate)),
  );
}

/** Texto seguro para un subtítulo: una flecha se leería como línea de tiempo. */
const cleanSrt = (text: string) => text.replace(/-->/g, '->').trim();
const cleanVtt = (text: string) =>
  cleanSrt(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function toSrt(cues: readonly TimedCue[]): string {
  return cues
    .map((cue, i) =>
      [
        String(i + 1),
        `${subtitleTimestamp(cue.start, ',')} --> ${subtitleTimestamp(cue.end, ',')}`,
        ...cue.lines.map(cleanSrt),
        '',
      ].join('\n'),
    )
    .join('\n');
}

export function toVtt(cues: readonly TimedCue[]): string {
  const body = cues.map((cue) =>
    [
      `${subtitleTimestamp(cue.start, '.')} --> ${subtitleTimestamp(cue.end, '.')}`,
      ...cue.lines.map(cleanVtt),
      '',
    ].join('\n'),
  );
  return ['WEBVTT', '', ...body].join('\n');
}
