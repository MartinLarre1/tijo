// Ajustes del sitio que puedes cambiar sin tocar el resto del código.
// Los enlaces también se pueden definir con variables de entorno (ver `.env.example`).

import type { ThemePreference } from '@/core/theme';
import type { Locale } from '@/i18n';

/**
 * Tema cuando la persona aún no eligió uno. 'dark' es la regla de marca ("oscuro primero").
 * Si prefieres seguir al sistema operativo, cambia a 'system' (y en public/theme-init.js).
 */
export const DEFAULT_THEME: ThemePreference = 'dark';

/** Idioma de la interfaz cuando la persona aún no eligió uno. */
export const DEFAULT_LOCALE: Locale = 'es';

/** Solo se aceptan enlaces https; cualquier otra cosa (incluido `javascript:`) se descarta. */
export function safeExternalUrl(value: string | undefined): string {
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

export type LinkEnv = {
  VITE_YOUTUBE_URL?: string;
  VITE_INSTAGRAM_URL?: string;
  VITE_TIKTOK_URL?: string;
  VITE_X_URL?: string;
  VITE_REPORT_URL?: string;
};

/**
 * Arma los enlaces del creador a partir de variables de entorno. Cadena vacía = aún no configurado:
 * el pie de página lo muestra como "próximamente" en lugar de un enlace roto.
 * Es una función pura para poder probarla con objetos explícitos, sin depender del entorno real.
 */
export function buildLinks(env: LinkEnv) {
  return {
    youtube: safeExternalUrl(env.VITE_YOUTUBE_URL),
    instagram: safeExternalUrl(env.VITE_INSTAGRAM_URL),
    tiktok: safeExternalUrl(env.VITE_TIKTOK_URL),
    x: safeExternalUrl(env.VITE_X_URL),
    /** Dónde reportar un problema (por ejemplo, los Issues de tu repositorio). */
    report: safeExternalUrl(env.VITE_REPORT_URL),
  } as const;
}

export const links = buildLinks(import.meta.env);

/**
 * Páginas oficiales para sacar una clave de API (verificadas el 2026-12-20).
 * Tijo nunca recibe la clave: la escribe cada persona y se queda en su navegador.
 */
export const aiKeyLinks = {
  groq: 'https://console.groq.com/keys',
  gemini: 'https://aistudio.google.com/apikey',
  openai: 'https://platform.openai.com/api-keys',
  anthropic: 'https://console.anthropic.com/settings/keys',
} as const;
