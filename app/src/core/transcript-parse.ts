// Lee transcripciones SRT y VTT y las convierte en `Transcript` (segmentos con palabras y tiempos).
// Tolerante a las rarezas reales: BOM, saltos de Windows, coma o punto en los milisegundos, horas
// opcionales, líneas en blanco de más, índices que faltan, etiquetas HTML/VTT, ajustes de cue,
// bloques NOTE/STYLE y subtítulos "rodantes" de YouTube (cada cue repite la línea anterior).
//
// SRT y VTT solo traen tiempos por cue, no por palabra: los tiempos de las palabras se ESTIMAN
// repartiendo la duración del cue según el largo de cada palabra (`wordTimings: 'estimated'`).

import { detectTranscriptFormat, type TranscriptFormat } from './files';
import { detectLanguage } from './language';
import type { Segment, Transcript, Word } from './types';

export type ParseWarning =
  'rollingCaptionsMerged' | 'overlapsFixed' | 'zeroDurationFixed' | 'nonSpeechDropped';

export type ParseResult =
  | { ok: true; transcript: Transcript; format: TranscriptFormat; warnings: ParseWarning[] }
  | { ok: false; error: 'empty' | 'noTimings' | 'noCues' };

const TS = String.raw`(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})`;
const TIMING = new RegExp(`^\\s*${TS}\\s*-->\\s*${TS}(?:\\s+.*)?$`);

function toSeconds(
  h: string | undefined,
  m: string | undefined,
  s: string | undefined,
  ms: string | undefined,
): number {
  return Number(h ?? 0) * 3600 + Number(m ?? 0) * 60 + Number(s ?? 0) + Number(`0.${ms ?? '0'}`);
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

type RawCue = { start: number; end: number; lines: string[] };
type Cue = { start: number; end: number; text: string; speaker?: string };

const ENTITIES: [RegExp, string][] = [
  [/&nbsp;/g, ' '],
  [/&lt;/g, '<'],
  [/&gt;/g, '>'],
  [/&quot;/g, '"'],
  [/&#39;|&apos;/g, "'"],
  [/&amp;/g, '&'], // al final, para no decodificar dos veces
];

function cleanCueText(raw: string): { text: string; speaker?: string } {
  const speaker = /<v(?:\.[^\s>]+)?\s+([^>]+)>/.exec(raw)?.[1]?.trim();
  let text = raw.replace(/\{\\[^}]*\}/g, '').replace(/<[^>]*>/g, '');
  for (const [pattern, replacement] of ENTITIES) text = text.replace(pattern, replacement);
  text = text.replace(/\s+/g, ' ').trim();
  return speaker ? { text, speaker } : { text };
}

const isNonSpeech = (text: string) => /^[[(♪].*[\])♪]$/.test(text) || /^[♪\s]+$/.test(text);

/** Reparte el cue entre sus palabras según su largo. Los tiempos son estimados, no medidos. */
function spreadWords(text: string, start: number, end: number): Word[] {
  const tokens = text.split(' ').filter(Boolean);
  const weights = tokens.map((token) => token.length + 1);
  const total = weights.reduce((a, b) => a + b, 0);
  let cursor = 0;
  return tokens.map((token, index) => {
    const from = start + (cursor / total) * (end - start);
    cursor += weights[index] ?? 1;
    const to = start + (cursor / total) * (end - start);
    return { text: token, start: round3(from), end: round3(to) };
  });
}

/** Cues pegados: si el siguiente empieza a menos de esto (s) del fin del anterior, puede ser un subtítulo rodante. */
const ROLLING_GAP_SECONDS = 0.1;

/**
 * Quita del inicio de `current` las palabras con las que acaba `previous` (subtítulos rodantes).
 * `minWords` evita comerse una palabra legítima repetida ("... la casa de" / "de mi abuela").
 */
function stripRepeatedPrefix(previous: string, current: string, minWords: number): string {
  const prev = previous.split(' ');
  const cur = current.split(' ');
  for (let k = Math.min(prev.length, cur.length); k >= minWords; k -= 1) {
    if (prev.slice(-k).join(' ') === cur.slice(0, k).join(' ')) return cur.slice(k).join(' ');
  }
  return current;
}

export type ParseOptions = { format?: TranscriptFormat | 'auto'; now?: string };

export function parseTranscript(input: string, options: ParseOptions = {}): ParseResult {
  const text = input.replace(/^\uFEFF/, '');
  if (text.trim() === '') return { ok: false, error: 'empty' };

  const lines = text.split(/\r\n|\r|\n/);
  const raws: RawCue[] = [];
  let current: RawCue | null = null;
  let open = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const match = TIMING.exec(line);
    if (match) {
      current = {
        start: toSeconds(match[1], match[2], match[3], match[4]),
        end: toSeconds(match[5], match[6], match[7], match[8]),
        lines: [],
      };
      raws.push(current);
      open = true;
    } else if (line.trim() === '') {
      open = false; // lo que siga hasta el próximo tiempo (identificador, NOTE, STYLE) no es texto de cue
    } else if (open && current) {
      // Índice SRT pegado al cue anterior (cuando falta la línea en blanco): no es texto.
      if (/^\d+$/.test(line.trim()) && TIMING.test(lines[i + 1] ?? '')) continue;
      current.lines.push(line);
    }
  }
  if (raws.length === 0) return { ok: false, error: 'noTimings' };

  const warnings = new Set<ParseWarning>();
  const cues: Cue[] = [];
  for (const raw of raws) {
    const { text: cleaned, speaker } = cleanCueText(raw.lines.join(' '));
    if (cleaned === '') continue;
    if (isNonSpeech(cleaned)) {
      warnings.add('nonSpeechDropped');
      continue;
    }
    const { start } = raw;
    let { end } = raw;
    if (end <= start) {
      end = start + Math.max(0.5, cleaned.split(' ').length * 0.3);
      warnings.add('zeroDurationFixed');
    }
    cues.push({ start, end, text: cleaned, ...(speaker ? { speaker } : {}) });
  }
  cues.sort((a, b) => a.start - b.start);

  // Subtítulos rodantes y solapes.
  const merged: Cue[] = [];
  for (const cue of cues) {
    const previous = merged[merged.length - 1];
    const overlaps = previous !== undefined && cue.start < previous.end;
    const contiguous =
      previous !== undefined && !overlaps && cue.start - previous.end <= ROLLING_GAP_SECONDS;
    if (previous && overlaps && cue.text === previous.text) {
      previous.end = Math.max(previous.end, cue.end);
      warnings.add('rollingCaptionsMerged');
      continue;
    }
    if (previous && (overlaps || contiguous)) {
      const stripped = stripRepeatedPrefix(previous.text, cue.text, overlaps ? 1 : 2);
      if (stripped !== cue.text) {
        warnings.add('rollingCaptionsMerged');
        if (stripped === '') continue;
        cue.text = stripped;
      }
      if (overlaps) {
        previous.end = Math.max(previous.start + 0.1, Math.min(previous.end, cue.start));
        warnings.add('overlapsFixed');
      }
    }
    merged.push(cue);
  }
  if (merged.length === 0) return { ok: false, error: 'noCues' };

  const segments: Segment[] = merged.map((cue, index) => ({
    id: `s${index + 1}`,
    start: round3(cue.start),
    end: round3(cue.end),
    text: cue.text,
    words: spreadWords(cue.text, cue.start, cue.end),
    ...(cue.speaker ? { speaker: cue.speaker } : {}),
  }));

  const format =
    options.format && options.format !== 'auto' ? options.format : detectTranscriptFormat(text);
  const resolvedFormat: TranscriptFormat =
    format === 'txt' ? (/^\s*WEBVTT/i.test(text) ? 'vtt' : 'srt') : format;
  const transcript: Transcript = {
    language: detectLanguage(segments.map((s) => s.text).join(' ')),
    duration: segments[segments.length - 1]?.end ?? 0,
    segments,
    provider: `import-${resolvedFormat}`,
    createdAt: options.now ?? new Date().toISOString(),
    wordTimings: 'estimated',
  };
  return { ok: true, transcript, format: resolvedFormat, warnings: [...warnings] };
}
