// Preferencias de la persona (tema e idioma). Se guardan en localStorage porque `public/theme-init.js`
// necesita leerlas de forma síncrona antes de pintar. El resto de ajustes (motor, claves...) vive en IndexedDB.

import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { DEFAULT_LOCALE, DEFAULT_THEME } from '@/config';
import {
  parseThemePreference,
  resolveTheme,
  type ResolvedTheme,
  type ThemePreference,
} from '@/core/theme';
import { parseLocale, type Locale } from '@/i18n';

const THEME_KEY = 'tijo.theme';
const LOCALE_KEY = 'tijo.locale';
const LIGHT_QUERY = '(prefers-color-scheme: light)';

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // modo privado o almacenamiento bloqueado: seguimos con los valores por defecto
  }
}

function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Sin almacenamiento la preferencia dura solo esta sesión; no es un error.
  }
}

function systemPrefersLight(): boolean {
  return window.matchMedia(LIGHT_QUERY).matches;
}

function applyTheme(preference: ThemePreference): void {
  document.documentElement.setAttribute(
    'data-theme',
    resolveTheme(preference, systemPrefersLight()),
  );
}

function applyLocale(locale: Locale): void {
  document.documentElement.setAttribute('lang', locale);
}

type PreferencesState = {
  theme: ThemePreference;
  locale: Locale;
  setTheme: (theme: ThemePreference) => void;
  setLocale: (locale: Locale) => void;
};

export const usePreferences = create<PreferencesState>((set) => ({
  theme: parseThemePreference(readStored(THEME_KEY), DEFAULT_THEME),
  locale: parseLocale(readStored(LOCALE_KEY), DEFAULT_LOCALE),
  setTheme: (theme) => {
    writeStored(THEME_KEY, theme);
    applyTheme(theme);
    set({ theme });
  },
  setLocale: (locale) => {
    writeStored(LOCALE_KEY, locale);
    applyLocale(locale);
    set({ locale });
  },
}));

/** Se llama una vez al arrancar: deja el HTML con el tema/idioma correctos y sigue al sistema si toca. */
export function initPreferences(): void {
  const { theme, locale } = usePreferences.getState();
  applyTheme(theme);
  applyLocale(locale);
  window.matchMedia(LIGHT_QUERY).addEventListener('change', () => {
    if (usePreferences.getState().theme === 'system') applyTheme('system');
  });
}

function subscribeToSystemTheme(onChange: () => void): () => void {
  const query = window.matchMedia(LIGHT_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** El tema que se está mostrando de verdad ('system' ya resuelto). */
export function useResolvedTheme(): ResolvedTheme {
  const theme = usePreferences((state) => state.theme);
  const systemLight = useSyncExternalStore(subscribeToSystemTheme, systemPrefersLight, () => false);
  return resolveTheme(theme, systemLight);
}
