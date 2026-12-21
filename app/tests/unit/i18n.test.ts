import { describe, expect, it } from 'vitest';
import { parseRichText } from '../../src/core/rich-text';
import { dictionaries, flatten, parseLocale, translate, type MessageKey } from '../../src/i18n';

const es = dictionaries.es;
const en = dictionaries.en;

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('i18n: es y en', () => {
  it('tienen exactamente las mismas claves', () => {
    const onlyEs = Object.keys(es).filter((key) => !(key in en));
    const onlyEn = Object.keys(en).filter((key) => !(key in es));
    expect(onlyEs, 'claves que faltan en en.json').toEqual([]);
    expect(onlyEn, 'claves que sobran en en.json').toEqual([]);
  });

  it('no hay textos vacíos', () => {
    for (const [locale, table] of Object.entries({ es, en })) {
      for (const [key, value] of Object.entries(table)) {
        expect(value.trim(), `${locale}: ${key}`).not.toBe('');
      }
    }
  });

  it('cada clave usa los mismos {marcadores} en los dos idiomas', () => {
    for (const key of Object.keys(es)) {
      expect(placeholders(en[key] ?? ''), key).toEqual(placeholders(es[key] ?? ''));
    }
  });

  it('todos los enlaces [texto](url) de los textos son válidos y seguros', () => {
    for (const [locale, table] of Object.entries({ es, en })) {
      for (const [key, value] of Object.entries(table)) {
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

  it('parseLocale acepta solo es/en', () => {
    expect(parseLocale('en', 'es')).toBe('en');
    expect(parseLocale('fr', 'es')).toBe('es');
    expect(parseLocale(null, 'en')).toBe('en');
  });
});
