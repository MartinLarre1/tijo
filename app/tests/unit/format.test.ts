import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatDuration,
  formatTimecode,
  slugify,
  stripExtension,
} from '../../src/core/format';

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [512, '512 B'],
    [1536, '1.5 KB'],
    [10240, '10 KB'],
    [1024 ** 3, '1.0 GB'],
    [5.5 * 1024 ** 3, '5.5 GB'],
    [-5, '0 B'],
    [Number.NaN, '0 B'],
  ])('%s -> %s', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected);
  });
});

describe('formatDuration', () => {
  it.each([
    [0, '0 s'],
    [45, '45 s'],
    [59.6, '1 min'],
    [90, '1 min 30 s'],
    [600, '10 min'],
    [605, '10 min'],
    [3600, '1 h'],
    [4324, '1 h 12 min'],
    [7200, '2 h'],
    [Number.NaN, '0 s'],
    [-3, '0 s'],
  ])('%s s -> %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });
});

describe('formatTimecode', () => {
  it('trunca a segundos y usa HH:MM:SS', () => {
    expect(formatTimecode(0)).toBe('00:00:00');
    expect(formatTimecode(725.9)).toBe('00:12:05');
    expect(formatTimecode(3600)).toBe('01:00:00');
    expect(formatTimecode(59.999)).toBe('00:00:59');
    expect(formatTimecode(-1)).toBe('00:00:00');
  });
});

describe('slugify y stripExtension', () => {
  it('slugify quita tildes y símbolos, y nunca devuelve vacío', () => {
    expect(slugify('Mi Video: ¡Parte 1!')).toBe('mi-video-parte-1');
    expect(slugify('Reunión señor Año')).toBe('reunion-senor-ano');
    expect(slugify('!!!')).toBe('proyecto');
    expect(slugify('')).toBe('proyecto');
    expect(slugify('', 'x')).toBe('x');
    expect(slugify('a'.repeat(100)).length).toBeLessThanOrEqual(60);
  });

  it('stripExtension solo quita la última extensión', () => {
    expect(stripExtension('podcast_ep42.mp4')).toBe('podcast_ep42');
    expect(stripExtension('a.b.c.mkv')).toBe('a.b.c');
    expect(stripExtension('sinextension')).toBe('sinextension');
    expect(stripExtension('.oculto')).toBe('.oculto');
  });
});
