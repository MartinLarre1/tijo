import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  DEFAULT_THEME,
  aiKeyLinks,
  buildLinks,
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

describe('buildLinks', () => {
  const EMPTY = { instagram: '', report: '' };

  it('sin variables, todos los enlaces quedan vacíos (el pie no los muestra)', () => {
    expect(buildLinks({})).toEqual(EMPTY);
  });

  it('lee cada variable y descarta las inseguras', () => {
    expect(
      buildLinks({
        VITE_INSTAGRAM_URL: 'https://www.instagram.com/x',
        VITE_REPORT_URL: 'javascript:alert(1)',
      }),
    ).toEqual({ ...EMPTY, instagram: 'https://www.instagram.com/x' });
  });

  // `links` sale del entorno real (por ejemplo, un .env.local de quien desarrolla): no se asume su contenido.
  it('`links` tiene siempre las dos claves y todas son texto', () => {
    expect(Object.keys(links).sort()).toEqual(['instagram', 'report']);
    for (const value of Object.values(links)) expect(typeof value).toBe('string');
  });
});

describe('config', () => {
  it('por defecto: tema oscuro (regla de marca) e idioma español', () => {
    expect(DEFAULT_THEME).toBe('dark');
    expect(DEFAULT_LOCALE).toBe('es');
  });

  it('los enlaces de claves de IA son https de las páginas oficiales', () => {
    for (const url of Object.values(aiKeyLinks)) expect(url).toMatch(/^https:\/\//);
  });
});
