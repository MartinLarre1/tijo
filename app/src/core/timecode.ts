// Timecode: segundos <-> cuadros <-> "HH:MM:SS:FF". Puro. Lo usan los exportadores de línea de tiempo.
//
// Las tasas NTSC (23,976, 29,97 y 59,94) se guardan como "base nominal + reducción NTSC" (24, 30 o 60 con
// ×1000/1001), igual que el XML de Final Cut 7 (`<timebase>` + `<ntsc>`), así no se acumula error de coma flotante.
// El timecode es siempre NON-DROP FRAME: se cuenta con la base nominal (30 cuadros por "segundo" de timecode aunque
// pasen 29,97 por segundo real). Por eso, en 29,97, una hora de video real se rotula 00:59:56:12. No se ofrece
// drop-frame: los editores importan bien el non-drop y la diferencia es solo cómo se rotula.

import { FRAME_RATES, type FrameRate } from './types';

export { FRAME_RATES, type FrameRate };

/** Como lo escribe el XML de Final Cut 7: base entera y si lleva la reducción NTSC (×1000/1001). */
export type Rate = { timebase: number; ntsc: boolean };

export function rateOf(fps: FrameRate): Rate {
  const ntsc = !Number.isInteger(fps);
  return { timebase: ntsc ? Math.round(fps) : fps, ntsc };
}

/** Cuadros por segundo reales. */
export const framesPerSecond = (rate: Rate): number =>
  rate.ntsc ? (rate.timebase * 1000) / 1001 : rate.timebase;

/** El cuadro más cercano a un instante (el margen evita que 0,4 s × 25 caiga en 9,999…). */
export function secondsToFrames(seconds: number, rate: Rate): number {
  const exact = rate.ntsc ? (seconds * rate.timebase * 1000) / 1001 : seconds * rate.timebase;
  return Math.max(0, Math.round(exact + 1e-9));
}

export function framesToSeconds(frames: number, rate: Rate): number {
  return frames / framesPerSecond(rate);
}

const two = (n: number) => String(n).padStart(2, '0');

/** "HH:MM:SS:FF" non-drop. Las horas siguen contando después de 23 (no da la vuelta). */
export function framesToTimecode(frames: number, rate: Rate): string {
  const base = rate.timebase;
  const total = Math.max(0, Math.round(frames));
  const ff = total % base;
  const totalSeconds = Math.floor(total / base);
  const ss = totalSeconds % 60;
  const mm = Math.floor(totalSeconds / 60) % 60;
  const hh = Math.floor(totalSeconds / 3600);
  return `${two(hh)}:${two(mm)}:${two(ss)}:${two(ff)}`;
}

/** Lo contrario de `framesToTimecode`. Devuelve null si no es un timecode válido para esa base. */
export function timecodeToFrames(timecode: string, rate: Rate): number | null {
  const match = /^(\d{2,}):(\d{2}):(\d{2})[:;](\d{2})$/.exec(timecode.trim());
  if (!match) return null;
  const [hh, mm, ss, ff] = match.slice(1).map(Number) as [number, number, number, number];
  if (mm > 59 || ss > 59 || ff >= rate.timebase) return null;
  return ((hh * 60 + mm) * 60 + ss) * rate.timebase + ff;
}

export const secondsToTimecode = (seconds: number, rate: Rate): string =>
  framesToTimecode(secondsToFrames(seconds, rate), rate);

/** Diferencia relativa aceptada al reconocer una tasa medida (29,96 o 30,01 cuentan como 29,97 y 30). */
const SNAP_TOLERANCE = 0.0007;

/**
 * La tasa de la lista que corresponde a una medida (mediabunny da el promedio de paquetes por segundo, que puede
 * salir 29,96 o 30,01). Null si no hay medida o si no se parece a ninguna (video de tasa variable, por ejemplo).
 */
export function snapFrameRate(measured: number | undefined): FrameRate | null {
  if (measured === undefined || !Number.isFinite(measured) || measured <= 0) return null;
  let best: FrameRate | null = null;
  let bestError = Infinity;
  for (const fps of FRAME_RATES) {
    const exact = framesPerSecond(rateOf(fps));
    const error = Math.abs(exact - measured) / exact;
    if (error < bestError) {
      best = fps;
      bestError = error;
    }
  }
  return bestError <= SNAP_TOLERANCE ? best : null;
}
