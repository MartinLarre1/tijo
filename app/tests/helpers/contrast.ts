// Ayudantes de pruebas para leer los tokens de marca y calcular contraste WCAG 2.x.

export type TokenMap = Record<string, string>;
export type ThemeTokens = { dark: TokenMap; light: TokenMap };

function declarations(block: string): TokenMap {
  const out: TokenMap = {};
  for (const match of block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
    const [, name, value] = match;
    // Minúsculas: #17110A y #17110a son el mismo color (Prettier normaliza el caso al formatear).
    if (name && value) out[name] = value.trim().toLowerCase();
  }
  return out;
}

/** Lee las variables de `:root, [data-theme="dark"]` y de `[data-theme="light"]` de un tokens.css. */
export function parseTokens(css: string): ThemeTokens {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  // Prettier puede cambiar las comillas del selector ("dark" -> 'dark'): se aceptan ambas.
  const dark = /:root,\s*\[data-theme=["']dark["']\]\s*\{([^}]*)\}/.exec(clean)?.[1];
  const light = /\[data-theme=["']light["']\]\s*\{([^}]*)\}/.exec(clean)?.[1];
  if (dark === undefined || light === undefined)
    throw new Error('tokens.css: faltan bloques de tema');
  return { dark: declarations(dark), light: declarations(light) };
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m?.[1]) throw new Error(`Color hexadecimal inválido: "${hex}"`);
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Relación de contraste WCAG entre dos colores (1 a 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Equivalente a `color-mix(in srgb, a pct%, b)`: mezcla en sRGB, como el navegador. */
export function mix(a: string, b: string, pctA: number): string {
  const ra = hexToRgb(a);
  const rb = hexToRgb(b);
  const w = pctA / 100;
  const hex = ra.map((v, i) => Math.round(v * w + (rb[i] as number) * (1 - w)));
  return `#${hex.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
