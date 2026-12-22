// Subtítulos y gancho de un clip en formato ASS, para que ffmpeg (libass) los dibuje sobre el video. Puro.
//
// Copia la vista previa del editor (`ClipPreview` + `Editor.module.css`): mismas medidas sobre un cuadro de 1080 de ancho,
// mismos colores y mismo reparto de palabras (`buildCaptions`). Cada línea va con su posición exacta y cada cambio de
// palabra resaltada es un evento aparte: así no se depende de cómo libass parte las líneas ni de sus efectos de karaoke.

import type { CaptionCue, CaptionWord } from '../captions';
import { HOOK_SECONDS, type ClipRange } from '../clip';
import type { ClipEdits } from '../types';

/** Colores del clip: los del tema oscuro de la marca (un test los compara con tokens.css). */
export const CLIP_COLORS = {
  ink: '#f6efd9',
  gold: '#dab04a',
  'on-gold': '#17110a',
  'bg-deep': '#0e0a05',
} as const;

/** Ancho de un texto en DM Sans ExtraBold, en múltiplos del tamaño de letra. */
export type MeasureText = (text: string) => number;

export type AssInput = {
  /** Tramo del video original: el cero del clip es `range.start`. */
  range: ClipRange;
  /** Cuadro de 1080 de ancho (OUTPUT_SIZES); ffmpeg lo escala al tamaño de salida. */
  size: { width: number; height: number };
  captions: Pick<ClipEdits['captions'], 'style' | 'position' | 'fontSize'>;
  /** Vacío = sin subtítulos. */
  cues: readonly CaptionCue[];
  hookText?: string;
  measure: MeasureText;
};

/**
 * ASS mide la letra por la altura de la fuente (ascendente + descendente, tabla OS/2) y CSS por el "em". Para DM Sans:
 * (1012 + 310) / 1000. Un test lo lee del archivo de la fuente.
 */
export const ASS_FONT_SCALE = 1.322;

const LINE_HEIGHT = 1.2;
const HOOK = { fontSize: 75.6, top: 0.1, maxWidth: 0.86, padX: 0.6, padY: 0.35, radius: 0.25 };
const HOOK_LINE_HEIGHT = 1.15;

// ---------- Texto ----------

/** Lo que DM Sans sabe dibujar (un test lo compara con la fuente). Lo demás saldría como un cuadrado vacío. */
const SUPPORTED =
  /[ -~\u00a0-\u00ac\u00ae-\u0107\u010a-\u011b\u011e-\u0123\u0126-\u0133\u0136\u0137\u0139-\u0148\u014a-\u015b\u015e-\u0165\u0168-\u017e\u2013\u2014\u2018-\u201a\u201c-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122\u2190-\u2199\u2212\u2248\u2260\u2264\u2265]/;
/** No se ven aunque falten: no vale la pena avisar. */
const INVISIBLE = /[\u00ad\u200b-\u200f\u2060\ufeff]|\p{Variation_Selector}/u;

/** Los caracteres del texto que la fuente no tiene (emojis, otros alfabetos), sin repetir. */
export function unsupportedCharacters(text: string): string[] {
  const missing = Array.from(text.normalize('NFC')).filter(
    (char) => !/\s/.test(char) && !SUPPORTED.test(char) && !INVISIBLE.test(char),
  );
  return [...new Set(missing)];
}

const drawable = (text: string) =>
  Array.from(text.normalize('NFC').replace(/\s+/g, ' '))
    .filter((char) => SUPPORTED.test(char))
    .join('')
    .trim();

/** En ASS las llaves abren órdenes y la barra invertida también: se escapan (la barra no se puede, y pasa a "/"). */
const escapeAss = (text: string) => text.replace(/\\/g, '/').replace(/[{}]/g, '\\$&');

// ---------- Piezas del formato ----------

const centiseconds = (seconds: number) => Math.max(0, Math.round(seconds * 100));

function timestamp(cs: number): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const seconds = Math.floor(cs / 100);
  return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}.${two(cs % 100)}`;
}

/** "#rrggbb" -> "BBGGRR", el orden de ASS. */
const bgr = (hex: string) => (hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3)).toUpperCase();
const num = (value: number) => String(Math.round(value * 100) / 100);

const event = (layer: number, from: number, to: number, style: string, text: string) =>
  `Dialogue: ${layer},${timestamp(from)},${timestamp(to)},${style},,0,0,0,,${text}`;

function styleLine(name: string, font: string, bold: boolean, color: string, outline: boolean) {
  const main = `&H00${bgr(color)}`;
  const edge = `&H00${bgr(CLIP_COLORS['bg-deep'])}`;
  // Name, Fontname, Fontsize, Primary, Secondary, Outline, Back, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY,
  // Spacing, Angle, BorderStyle, Outline, Shadow, Alignment (5 = centro), MarginL, MarginR, MarginV, Encoding
  return `Style: ${name},${font},60,${main},${main},${edge},${edge},${bold ? -1 : 0},0,0,0,100,100,0,0,1,${outline ? 1 : 0},0,5,0,0,0,1`;
}

// ---------- Subtítulos ----------

const GOLD_ON = `{\\c&H${bgr(CLIP_COLORS.gold)}&}`;
const GOLD_OFF = '{\\c}';

function captionEvents(input: AssInput): string[] {
  const { captions, size, range } = input;
  const karaoke = captions.style === 'karaoke';
  const limit = centiseconds(range.end - range.start);
  const events: string[] = [];

  for (const cue of input.cues) {
    const textOf = (word: CaptionWord) =>
      escapeAss(drawable(karaoke ? word.text.toLocaleUpperCase() : word.text));
    const words = cue.lines.flat();
    const from = Math.min(limit, centiseconds(cue.start - range.start));
    const to = Math.min(limit, centiseconds(cue.end - range.start));

    // Cada momento en que cambia la palabra resaltada. `spoken` = última que empezó a sonar.
    const steps: { from: number; spoken: number }[] = [{ from, spoken: -1 }];
    words.forEach((word, spoken) => {
      const at = Math.max(from, centiseconds(word.start - range.start));
      const last = steps[steps.length - 1];
      if (last && at <= last.from) last.spoken = spoken;
      else steps.push({ from: at, spoken });
    });
    const states = captions.style === 'clean' ? [{ from, spoken: -1 }] : steps;

    const fontSize = captions.fontSize * cue.scale;
    const lineHeight = fontSize * LINE_HEIGHT;
    const top = captions.position * (size.height - lineHeight * cue.lines.length);
    const look = `\\fs${num(fontSize * ASS_FONT_SCALE)}\\bord${num(fontSize * 0.06)}\\blur${num(fontSize * 0.09)}`;

    states.forEach((state, i) => {
      const until = Math.min(to, states[i + 1]?.from ?? to);
      if (until <= state.from) return;
      let position = 0;
      cue.lines.forEach((line, row) => {
        const text = line
          .map((word) => {
            const index = position++;
            const lit = karaoke ? index <= state.spoken : index === state.spoken;
            const shown = textOf(word);
            return shown && lit && captions.style !== 'clean' ? GOLD_ON + shown + GOLD_OFF : shown;
          })
          .filter(Boolean)
          .join(' ');
        if (!text) return;
        const y = top + (row + 0.5) * lineHeight;
        events.push(
          event(
            0,
            state.from,
            until,
            karaoke ? 'Karaoke' : 'Caption',
            `{\\pos(${num(size.width / 2)},${num(y)})${look}}${text}`,
          ),
        );
      });
    });
  }
  return events;
}

// ---------- Gancho ----------

/** Reparte el texto en líneas que caben en `max` (en "em"). Una palabra más ancha que la línea se parte. */
export function wrapText(text: string, max: number, measure: MeasureText): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const joined = line ? `${line} ${word}` : word;
    if (measure(joined) <= max) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const char of Array.from(word)) {
      if (line && measure(line + char) > max) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Rectángulo de esquinas redondeadas en el lenguaje de dibujo de ASS, con origen en su esquina superior izquierda. */
function roundedBox(width: number, height: number, radius: number): string {
  const [w, h, r] = [width, height, radius].map(Math.round) as [number, number, number];
  const k = Math.round(r * 0.45); // Distancia de los puntos de control para que la curva sea casi un círculo.
  return [
    `m ${r} 0 l ${w - r} 0`,
    `b ${w - k} 0 ${w} ${k} ${w} ${r} l ${w} ${h - r}`,
    `b ${w} ${h - k} ${w - k} ${h} ${w - r} ${h} l ${r} ${h}`,
    `b ${k} ${h} 0 ${h - k} 0 ${h - r} l 0 ${r}`,
    `b 0 ${k} ${k} 0 ${r} 0`,
  ].join(' ');
}

function hookEvents({ hookText, size, range, measure }: AssInput): string[] {
  const text = drawable(hookText ?? '');
  if (!text) return [];
  const em = HOOK.fontSize;
  const inner = (size.width * HOOK.maxWidth) / em - HOOK.padX * 2;
  const lines = wrapText(text, inner, measure);
  // Igual que en CSS: con una sola línea la caja abraza el texto; si hubo que partirlo, usa todo el ancho permitido.
  const width = (lines.length === 1 ? measure(text) : inner) * em + HOOK.padX * em * 2;
  const height = (lines.length * HOOK_LINE_HEIGHT + HOOK.padY * 2) * em;
  const top = size.height * HOOK.top;
  const to = centiseconds(Math.min(HOOK_SECONDS, range.end - range.start));
  const box = `{\\an7\\pos(${num((size.width - width) / 2)},${num(top)})\\p1}${roundedBox(width, height, HOOK.radius * em)}{\\p0}`;
  return [
    event(1, 0, to, 'HookBox', box),
    ...lines.map((line, row) => {
      const y = top + (HOOK.padY + (row + 0.5) * HOOK_LINE_HEIGHT) * em;
      return event(
        2,
        0,
        to,
        'Hook',
        `{\\pos(${num(size.width / 2)},${num(y)})\\fs${num(em * ASS_FONT_SCALE)}}${escapeAss(line)}`,
      );
    }),
  ];
}

/** El archivo ASS del clip, o null si no hay nada que dibujar. */
export function buildAss(input: AssInput): string | null {
  const events = [...captionEvents(input), ...hookEvents(input)];
  if (events.length === 0) return null;
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${input.size.width}`,
    `PlayResY: ${input.size.height}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    'Kerning: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    styleLine('Caption', 'DM Sans', true, CLIP_COLORS.ink, true),
    styleLine('Karaoke', 'DM Sans ExtraBold', false, CLIP_COLORS.ink, true),
    styleLine('Hook', 'DM Sans ExtraBold', false, CLIP_COLORS['on-gold'], false),
    styleLine('HookBox', 'DM Sans', false, CLIP_COLORS.gold, false),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
    '',
  ].join('\n');
}
