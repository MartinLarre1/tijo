// i18n mínimo: diccionarios JSON anidados, claves tipadas con puntos ("landing.hero.title")
// e interpolación {nombre}. Español es la lengua base y el respaldo.

import en from './en.json';
import es from './es.json';
import fr from './fr.json';
import pt from './pt.json';

export type Locale = 'es' | 'en' | 'fr' | 'pt';
export const LOCALES: readonly Locale[] = ['es', 'en', 'fr', 'pt'];
/** Cada idioma se nombra en su propio idioma: no se traducen. */
export const LOCALE_NAMES: Record<Locale, string> = {
  es: 'Español',
  en: 'English',
  fr: 'Français',
  pt: 'Português',
};

type Messages = typeof es;

type Paths<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Paths<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** Todas las claves válidas, derivadas de `es.json`. Un typo en `t('...')` no compila. */
export type MessageKey = Paths<Messages>;

export type MessageVars = Record<string, string | number>;

/** Aplana `{ a: { b: "x" } }` a `{ "a.b": "x" }`. Exportada para las pruebas. */
export function flatten(tree: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out[path] = value;
    else if (value && typeof value === 'object')
      Object.assign(out, flatten(value as Record<string, unknown>, path));
  }
  return out;
}

export const dictionaries: Record<Locale, Record<string, string>> = {
  es: flatten(es),
  en: flatten(en),
  fr: flatten(fr),
  pt: flatten(pt),
};

export function parseLocale(value: unknown, fallback: Locale): Locale {
  return LOCALES.find((locale) => locale === value) ?? fallback;
}

export function translate(locale: Locale, key: MessageKey, vars?: MessageVars): string {
  const template = dictionaries[locale][key] ?? dictionaries.es[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}
