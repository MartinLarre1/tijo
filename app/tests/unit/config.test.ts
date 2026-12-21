import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  DEFAULT_THEME,
  aiKeyLinks,
  links,
  safeExternalUrl,
} from '../../src/config';

describe('safeExternalUrl', () => {
  it('acepta https y lo normaliza', () => {
    expect(safeExternalUrl('https://youtube.com/@tijo')).toBe('https://youtube.com/@tijo');
    expect(safeExternalUrl('https://example.com')).toBe('https://example.com/');
  });

  it('descarta http, javascript:, data: y basura', () => {
    expect(safeExternalUrl('http://example.com')).toBe('');
    expect(safeExternalUrl('javascript:alert(1)')).toBe('');
    expect(safeExternalUrl('data:text/html,<b>x</b>')).toBe('');
    expect(safeExternalUrl('no es una url')).toBe('');
    expect(safeExternalUrl('')).toBe('');
    expect(safeExternalUrl(undefined)).toBe('');
  });
});

describe('config', () => {
  it('sin variables de entorno, los enlaces del creador quedan vacíos (se muestran como "próximamente")', () => {
    expect(links).toEqual({ youtube: '', instagram: '', tiktok: '', x: '', report: '' });
  });

  it('por defecto: tema oscuro (regla de marca) e idioma español', () => {
    expect(DEFAULT_THEME).toBe('dark');
    expect(DEFAULT_LOCALE).toBe('es');
  });

  it('los enlaces de claves de IA son https de las páginas oficiales', () => {
    for (const url of Object.values(aiKeyLinks)) expect(url).toMatch(/^https:\/\//);
  });
});
