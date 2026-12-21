import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, mix, parseTokens, type TokenMap } from '../helpers/contrast';

const tokens = parseTokens(
  readFileSync(resolve(import.meta.dirname, '../../src/styles/tokens.css'), 'utf8'),
);

function colors(theme: TokenMap) {
  const get = (name: string) => {
    const value = theme[name];
    if (!value) throw new Error(`Falta el token --${name}`);
    return value;
  };
  return get;
}

// Pares (texto, fondo) que realmente usa la interfaz. Texto normal: 4.5:1. Elementos de interfaz: 3:1.
// El botón primario en hover usa --gold-bright en oscuro y --gold-deep en claro (ver components.css).
const themes = [
  { name: 'oscuro', theme: tokens.dark, hoverPrimary: 'gold-bright', hoverLink: 'gold-bright' },
  { name: 'claro', theme: tokens.light, hoverPrimary: 'gold-deep', hoverLink: 'gold-deep' },
] as const;

describe.each(themes)('contraste WCAG, tema $name', ({ theme, hoverPrimary, hoverLink }) => {
  const c = colors(theme);

  const textPairs: [string, string, string][] = [
    ['ink', 'bg', 'texto principal sobre la página'],
    ['ink', 'bg-deep', 'texto sobre encabezado y pie'],
    ['ink', 'surface', 'texto sobre tarjetas'],
    ['ink', 'surface-raised', 'texto en hover de botón secundario'],
    ['ink-muted', 'bg', 'texto secundario sobre la página'],
    ['ink-muted', 'bg-deep', 'texto secundario sobre encabezado y pie'],
    ['ink-muted', 'surface', 'texto secundario sobre tarjetas'],
    ['gold', 'bg', 'enlaces sobre la página'],
    ['gold', 'bg-deep', 'enlaces en el pie'],
    ['gold', 'surface', 'enlaces dentro de tarjetas'],
    ['on-gold', 'gold', 'texto del botón primario'],
    ['accent', 'bg', 'esmeralda como texto (éxito, mejor idea)'],
    ['accent', 'surface', 'esmeralda sobre tarjetas'],
  ];

  it.each(textPairs)('%s sobre %s ≥ 4.5:1 (%s)', (fg, bg) => {
    expect(contrast(c(fg), c(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it(`texto del botón primario en hover (--${hoverPrimary}) ≥ 4.5:1`, () => {
    expect(contrast(c('on-gold'), c(hoverPrimary))).toBeGreaterThanOrEqual(4.5);
  });

  it(`enlace en hover (--${hoverLink}) ≥ 4.5:1 sobre la página`, () => {
    expect(contrast(c(hoverLink), c('bg'))).toBeGreaterThanOrEqual(4.5);
  });

  it('el texto sobre la banda cálida de la landing (mezcla de tierra y fondo) ≥ 4.5:1', () => {
    const band = mix(c('earth'), c('bg'), 24);
    expect(contrast(c('ink'), band)).toBeGreaterThanOrEqual(4.5);
  });

  const uiPairs: [string, string, string][] = [
    ['gold', 'bg', 'anillo de foco'],
    ['gold', 'bg-deep', 'anillo de foco en encabezado'],
    ['gold', 'surface', 'anillo de foco en tarjetas'],
    ['ink-muted', 'bg', 'borde del botón secundario'],
    ['ink-muted', 'bg-deep', 'borde del botón secundario en el pie'],
    ['danger', 'surface', 'borde e icono de error'],
    ['accent', 'surface', 'punto esmeralda y anillo de la mejor idea'],
  ];

  it.each(uiPairs)('%s sobre %s ≥ 3:1 (%s)', (fg, bg) => {
    expect(contrast(c(fg), c(bg))).toBeGreaterThanOrEqual(3);
  });

  it('el borde del botón secundario también se ve sobre la banda cálida', () => {
    const band = mix(c('earth'), c('bg'), 24);
    expect(contrast(c('ink-muted'), band)).toBeGreaterThanOrEqual(3);
  });
});

describe('el CSS aplica los colores de hover que estas pruebas asumen', () => {
  const read = (file: string) =>
    readFileSync(resolve(import.meta.dirname, '../../src/styles', file), 'utf8');

  it('en tema claro, enlaces y botón primario oscurecen a --gold-deep en hover', () => {
    expect(read('base.css')).toMatch(
      /\[data-theme='light'\] a:hover\s*\{\s*color: var\(--gold-deep\)/,
    );
    expect(read('components.css')).toMatch(
      /\[data-theme='light'\] \.btn-primary\s*\{\s*--btn-hover: var\(--gold-deep\)/,
    );
  });

  it('en tema oscuro, enlaces y botón primario aclaran a --gold-bright en hover', () => {
    expect(read('base.css')).toMatch(/a:hover\s*\{\s*color: var\(--gold-bright\)/);
    expect(read('components.css')).toMatch(
      /\.btn-primary\s*\{\s*--btn-hover: var\(--gold-bright\)/,
    );
  });
});

describe('helper de contraste', () => {
  it('negro sobre blanco es 21:1 y un color sobre sí mismo es 1:1', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#17110A', '#17110A')).toBeCloseTo(1, 5);
  });

  it('reproduce las cifras de la guía de marca (BRAND.md)', () => {
    const dark = colors(tokens.dark);
    expect(contrast(dark('ink'), dark('bg'))).toBeCloseTo(16.3, 0);
    expect(contrast(dark('gold'), dark('bg'))).toBeCloseTo(9.2, 0);
  });
});
