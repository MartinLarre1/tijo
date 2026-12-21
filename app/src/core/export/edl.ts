// EDL CMX-3600: solo cortes. Un archivo por secuencia. Puro.
//
// Formato: encabezado TITLE/FCM, y por cada clip una línea de video y otra de audio con el MISMO número
// de evento (las dos pistas de un mismo corte), separadas por el comentario "* FROM CLIP NAME:". Un proyecto de solo
// audio lleva únicamente la línea de audio. El registro (rec) empieza en 01:00:00:00, como es costumbre, y avanza
// clip tras clip. Los tiempos de origen suponen que el archivo empieza en 00:00:00:00 (Tijo no lee el timecode que
// trae grabado el archivo; ver DECISIONS.md).
//
// Columnas: evento (3 dígitos), carrete (8), canal (5), transición (C = corte), y los cuatro timecodes.

import { framesToTimecode } from '../timecode';
import type { SourceKind } from '../types';
import type { ExportPlan, PlannedSequence } from './plan';

/** Carrete: CMX admite 8 caracteres; "AX" es el nombre habitual para "archivo auxiliar". */
const REEL = 'AX';
export const EDL_MAX_EVENTS = 999;

/** Un texto de una sola línea y sin caracteres de control (los títulos los escribe la persona). */
// eslint-disable-next-line no-control-regex
const oneLine = (text: string) => text.replace(/[\u0000-\u001f]+/g, ' ').trim();

export function buildEdl(
  plan: ExportPlan,
  sequence: PlannedSequence,
  source: { fileName: string; kind: SourceKind },
): string {
  const { rate } = plan;
  const recStart = rate.timebase * 3600;
  const tc = (frames: number) => framesToTimecode(frames, rate);
  const tracks = source.kind === 'audio' ? ['A'] : ['V', 'A'];
  const lines = [`TITLE: Tijo - ${oneLine(sequence.name)}`, 'FCM: NON-DROP FRAME', ''];

  sequence.items.slice(0, EDL_MAX_EVENTS).forEach((item, i) => {
    const event = String(i + 1).padStart(3, '0');
    const times = [
      tc(item.clip.srcIn),
      tc(item.clip.srcOut),
      tc(recStart + item.recIn),
      tc(recStart + item.recOut),
    ].join(' ');
    tracks.forEach((track, t) => {
      lines.push(`${event}  ${REEL.padEnd(8)} ${track.padEnd(5)} C        ${times}`);
      if (t === 0) lines.push(`* FROM CLIP NAME: ${oneLine(source.fileName)}`);
    });
    lines.push('');
  });
  return lines.join('\n');
}
