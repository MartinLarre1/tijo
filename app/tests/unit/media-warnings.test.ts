import { describe, expect, it } from 'vitest';
import { BIG_FILE_BYTES, assessMedia, hasBlockingWarning } from '../../src/core/media-warnings';

const base = { name: 'podcast.mp4', size: 100 * 1024 ** 2, duration: 600, maxVideoMinutes: 120 };

describe('assessMedia', () => {
  it('un video normal no genera avisos', () => {
    expect(assessMedia(base)).toEqual([]);
  });

  it('bloquea si supera la duración máxima del plan, y justo en el límite no', () => {
    const over = assessMedia({ ...base, duration: 120 * 60 + 1 });
    expect(over).toEqual([{ code: 'tooLong', severity: 'error', minutes: 121, limit: 120 }]);
    expect(hasBlockingWarning(over)).toBe(true);
    expect(assessMedia({ ...base, duration: 120 * 60 })).toEqual([]);
  });

  it('avisa (sin bloquear) de un archivo muy grande', () => {
    const warnings = assessMedia({ ...base, size: BIG_FILE_BYTES + 1 });
    expect(warnings).toEqual([{ code: 'veryBig', severity: 'warning', bytes: BIG_FILE_BYTES + 1 }]);
    expect(hasBlockingWarning(warnings)).toBe(false);
    expect(assessMedia({ ...base, size: BIG_FILE_BYTES })).toEqual([]);
  });

  it('avisa de un formato dudoso con su extensión', () => {
    expect(assessMedia({ ...base, name: 'viejo.avi' })).toEqual([
      { code: 'doubtfulFormat', severity: 'warning', extension: 'avi' },
    ]);
    expect(assessMedia({ ...base, name: 'sinextension' })).toEqual([
      { code: 'doubtfulFormat', severity: 'warning', extension: '?' },
    ]);
  });

  it('avisa si no se pudo leer la duración', () => {
    expect(assessMedia({ ...base, duration: undefined })).toEqual([
      { code: 'unknownDuration', severity: 'warning' },
    ]);
    expect(assessMedia({ ...base, duration: 0 })).toEqual([
      { code: 'unknownDuration', severity: 'warning' },
    ]);
  });

  it('acumula varios avisos', () => {
    const warnings = assessMedia({
      ...base,
      name: 'x.avi',
      size: BIG_FILE_BYTES + 5,
      duration: 99999,
    });
    expect(warnings.map((w) => w.code).sort()).toEqual(['doubtfulFormat', 'tooLong', 'veryBig']);
  });
});
