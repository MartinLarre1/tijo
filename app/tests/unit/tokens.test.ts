import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseTokens } from '../helpers/contrast';

const appTokens = resolve(import.meta.dirname, '../../src/styles/tokens.css');
const brandTokens = resolve(import.meta.dirname, '../../../brand/tokens.css');
const brandJson = resolve(import.meta.dirname, '../../../brand/tokens.json');
const haveBrand = existsSync(brandTokens) && existsSync(brandJson);

describe('tokens de marca', () => {
  it.skipIf(!haveBrand)('los colores de la app son idénticos a los de brand/tokens.css', () => {
    const app = parseTokens(readFileSync(appTokens, 'utf8'));
    const brand = parseTokens(readFileSync(brandTokens, 'utf8'));
    expect(app.dark).toEqual(brand.dark);
    expect(app.light).toEqual(brand.light);
  });

  it.skipIf(!haveBrand)('los colores coinciden con brand/tokens.json (fuente de verdad)', () => {
    const app = parseTokens(readFileSync(appTokens, 'utf8'));
    const json = JSON.parse(readFileSync(brandJson, 'utf8')) as {
      color: { tokens: { name: string; value: { dark: string; light: string } }[] };
    };
    for (const token of json.color.tokens) {
      expect(app.dark[token.name], `dark ${token.name}`).toBe(token.value.dark.toLowerCase());
      expect(app.light[token.name], `light ${token.name}`).toBe(token.value.light.toLowerCase());
    }
  });

  it('Fascinate se sirve desde /fonts en woff2 (no desde una ruta relativa ni un CDN)', () => {
    const css = readFileSync(appTokens, 'utf8');
    expect(css).toMatch(/url\(["']\/fonts\/Fascinate-Regular\.woff2["']\)/);
    expect(css).not.toMatch(/https?:\/\//);
  });
});
