import { describe, expect, it } from 'vitest';
import { parseRichText } from '../../src/core/rich-text';
import {
  dictionaries,
  flatten,
  LOCALES,
  parseLocale,
  translate,
  type MessageKey,
} from '../../src/i18n';

const es = dictionaries.es;
const translations = LOCALES.filter((locale) => locale !== 'es');

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('i18n: todos los idiomas', () => {
  it.each(translations)('%s tiene exactamente las mismas claves que es', (locale) => {
    const table = dictionaries[locale];
    const missing = Object.keys(es).filter((key) => !(key in table));
    const extra = Object.keys(table).filter((key) => !(key in es));
    expect(missing, `claves que faltan en ${locale}.json`).toEqual([]);
    expect(extra, `claves que sobran en ${locale}.json`).toEqual([]);
  });

  it('no hay textos vacíos', () => {
    for (const locale of LOCALES) {
      for (const [key, value] of Object.entries(dictionaries[locale])) {
        expect(value.trim(), `${locale}: ${key}`).not.toBe('');
      }
    }
  });

  it.each(translations)('%s usa los mismos {marcadores} que es en cada clave', (locale) => {
    for (const key of Object.keys(es)) {
      expect(placeholders(dictionaries[locale][key] ?? ''), key).toEqual(
        placeholders(es[key] ?? ''),
      );
    }
  });

  it('todos los enlaces [texto](url) de los textos son válidos y seguros', () => {
    for (const locale of LOCALES) {
      for (const [key, value] of Object.entries(dictionaries[locale])) {
        const declared = (value.match(/\]\(/g) ?? []).length;
        const parsed = parseRichText(value).filter((part) => part.type === 'link').length;
        expect(parsed, `${locale}: ${key} tiene un enlace roto o inseguro`).toBe(declared);
      }
    }
  });

  it('el texto en español sigue la guía: sin emojis ni "usted"', () => {
    const emoji = /\p{Extended_Pictographic}/u;
    for (const [key, value] of Object.entries(es)) {
      // © ® ™ son signos legales, no emojis, aunque Unicode los clasifique como pictogramas.
      expect(emoji.test(value.replace(/[©®™]/g, '')), `emoji en ${key}`).toBe(false);
      expect(/\busted(es)?\b/i.test(value), `trato formal en ${key}`).toBe(false);
    }
  });
});

describe('translate()', () => {
  it('devuelve el texto del idioma pedido', () => {
    expect(translate('es', 'nav.help')).toBe('Ayuda');
    expect(translate('en', 'nav.help')).toBe('Help');
  });

  it('interpola {marcadores} y deja intactos los que no recibe', () => {
    expect(translate('es', 'footer.copyright', { year: 2027 })).toBe('© 2027 Tijo. Beta gratuita.');
    expect(translate('es', 'footer.copyright')).toContain('{year}');
  });

  it('si falta la clave devuelve la propia clave en vez de romper', () => {
    expect(translate('es', 'no.existe' as MessageKey)).toBe('no.existe');
  });

  it('flatten aplana árboles anidados', () => {
    expect(flatten({ a: { b: 'x', c: { d: 'y' } }, e: 'z' })).toEqual({
      'a.b': 'x',
      'a.c.d': 'y',
      e: 'z',
    });
  });

  it('parseLocale acepta solo los idiomas que hay', () => {
    expect(parseLocale('en', 'es')).toBe('en');
    expect(parseLocale('fr', 'es')).toBe('fr');
    expect(parseLocale('pt', 'es')).toBe('pt');
    expect(parseLocale('de', 'es')).toBe('es');
    expect(parseLocale(null, 'en')).toBe('en');
  });
});
