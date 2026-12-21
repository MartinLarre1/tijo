// Lista de clips en CSV para una planilla. Puro.
//
// - Separador `;` y BOM UTF-8: Excel en español (y en otros idiomas con coma decimal) abre así cada dato en su
//   columna y con las tildes bien; Google Sheets y LibreOffice lo detectan solos.
// - Los tiempos van como "HH:MM:SS.mmm", sin decimales con coma o punto que una planilla pueda leer distinto.
// - Una celda que empieza por = + - @ se guarda con un apóstrofo delante, para que la planilla no la ejecute como
//   fórmula (los títulos los escribe la persona o una IA).

import { clipRange } from '../clip';
import { subtitleTimestamp } from './subtitles';
import type { PlannedClip } from './plan';

const SEPARATOR = ';';
const BOM = '\uFEFF';

export type CsvHeaders = {
  n: string;
  title: string;
  start: string;
  end: string;
  duration: string;
  score: string;
  file: string;
  hook: string;
};

/** Una celda: protegida contra fórmulas y entre comillas si hace falta. */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
}

export function buildCsv(clips: readonly PlannedClip[], headers: CsvHeaders): string {
  const time = (seconds: number) => subtitleTimestamp(seconds, '.');
  const rows = [
    [
      headers.n,
      headers.title,
      headers.start,
      headers.end,
      headers.duration,
      headers.score,
      headers.file,
      headers.hook,
    ],
    ...clips.map((clip) => {
      const range = clipRange(clip.idea);
      return [
        clip.n,
        clip.idea.title,
        time(range.start),
        time(range.end),
        time(range.end - range.start),
        Math.round(clip.idea.score),
        clip.name,
        clip.idea.hook,
      ];
    }),
  ];
  return BOM + rows.map((row) => row.map(csvCell).join(SEPARATOR)).join('\r\n') + '\r\n';
}
