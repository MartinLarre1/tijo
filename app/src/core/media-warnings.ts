// Avisos sobre el archivo que la persona eligió, antes de crear el proyecto. Puro y probado.
// Cada aviso lleva un `code` (la interfaz lo traduce) y datos; `error` bloquea, `warning` solo informa.

import { isCommonFormat, extensionOf } from './files';

export const BIG_FILE_BYTES = 2 * 1024 ** 3; // 2 GB

export type MediaWarning =
  | { code: 'tooLong'; severity: 'error'; minutes: number; limit: number }
  | { code: 'veryBig'; severity: 'warning'; bytes: number }
  | { code: 'doubtfulFormat'; severity: 'warning'; extension: string }
  | { code: 'unknownDuration'; severity: 'warning' };

export type MediaInfo = {
  name: string;
  size: number;
  /** Segundos, si el navegador pudo leerlos. */
  duration?: number;
  /** Máximo de minutos del plan actual (ver `getLimits()`). */
  maxVideoMinutes: number;
};

export function assessMedia(info: MediaInfo): MediaWarning[] {
  const warnings: MediaWarning[] = [];

  if (info.duration !== undefined && info.duration > info.maxVideoMinutes * 60) {
    warnings.push({
      code: 'tooLong',
      severity: 'error',
      minutes: Math.ceil(info.duration / 60),
      limit: info.maxVideoMinutes,
    });
  }
  if (info.size > BIG_FILE_BYTES) {
    warnings.push({ code: 'veryBig', severity: 'warning', bytes: info.size });
  }
  if (!isCommonFormat(info.name)) {
    warnings.push({
      code: 'doubtfulFormat',
      severity: 'warning',
      extension: extensionOf(info.name) || '?',
    });
  }
  if (info.duration === undefined || info.duration <= 0) {
    warnings.push({ code: 'unknownDuration', severity: 'warning' });
  }
  return warnings;
}

export function hasBlockingWarning(warnings: readonly MediaWarning[]): boolean {
  return warnings.some((warning) => warning.severity === 'error');
}
