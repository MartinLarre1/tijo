// Ajustes de la persona (motor de transcripción, proveedor de ideas, claves, duración por defecto).
// Puro: la lectura y escritura en IndexedDB está en storage/db.ts.
// PRIVACIDAD: las claves de API viven solo en este navegador. Nunca se versionan ni se exportan.

import { availableEngines, type TranscriptionEngine } from './types';

export const PROVIDERS = ['anthropic', 'openai', 'gemini', 'groq'] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export const IDEAS_PROVIDERS = ['heuristic', ...PROVIDERS] as const;
export type IdeasProvider = (typeof IDEAS_PROVIDERS)[number];

/** Proveedores de transcripción remota: reciben el AUDIO, así que piden confirmación la primera vez. */
export const REMOTE_TRANSCRIPTION = ['groq', 'openai'] as const;
export type RemoteTranscription = (typeof REMOTE_TRANSCRIPTION)[number];

export const MIN_SHORT_SECONDS = 10;
export const MAX_SHORT_SECONDS = 90;

export type Settings = {
  transcriptionEngine: TranscriptionEngine;
  ideasProvider: IdeasProvider;
  apiKeys: Partial<Record<ProviderId, string>>;
  /** Modelo elegido por proveedor. Sin valor (o con uno que ya no existe) se usa el primero de `providers/models.ts`. */
  models: Partial<Record<ProviderId, string>>;
  /** Duración deseada de los Shorts por defecto, en segundos. */
  defaultMinLen: number;
  defaultMaxLen: number;
  /** Si ya confirmó enviar el audio a ese proveedor (la confirmación se pide una vez). */
  remoteAudioConfirmed: Partial<Record<RemoteTranscription, boolean>>;
};

export const DEFAULT_SETTINGS: Settings = {
  // `base` y no `tiny`: con voz en español `tiny` en la CPU se equivocó en ~26% de las palabras y `base` en ~10%.
  transcriptionEngine: 'local-base',
  ideasProvider: 'heuristic',
  apiKeys: {},
  models: {},
  defaultMinLen: 20,
  defaultMaxLen: 60,
  remoteAudioConfirmed: {},
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Ajusta un rango de duración: entero, entre 10 y 90 s, y con mínimo <= máximo. */
export function clampLengths(min: number, max: number): { min: number; max: number } {
  const safe = (n: number, fallback: number) => (Number.isFinite(n) ? Math.round(n) : fallback);
  const lo = clamp(safe(min, DEFAULT_SETTINGS.defaultMinLen), MIN_SHORT_SECONDS, MAX_SHORT_SECONDS);
  const hi = clamp(safe(max, DEFAULT_SETTINGS.defaultMaxLen), lo, MAX_SHORT_SECONDS);
  return { min: lo, max: hi };
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Convierte lo que haya guardado (puede venir de una versión anterior o estar corrupto) en ajustes
 * válidos. Cada campo malo vuelve a su valor por defecto; nunca lanza.
 */
export function normalizeSettings(raw: unknown, today = new Date()): Settings {
  const input = isRecord(raw) ? raw : {};

  const textByProvider = (value: unknown): Partial<Record<ProviderId, string>> => {
    const result: Partial<Record<ProviderId, string>> = {};
    if (!isRecord(value)) return result;
    for (const provider of PROVIDERS) {
      const text = value[provider];
      if (typeof text === 'string' && text.trim() !== '') result[provider] = text.trim();
    }
    return result;
  };

  const remoteAudioConfirmed: Settings['remoteAudioConfirmed'] = {};
  if (isRecord(input.remoteAudioConfirmed)) {
    for (const provider of REMOTE_TRANSCRIPTION) {
      if (input.remoteAudioConfirmed[provider] === true) remoteAudioConfirmed[provider] = true;
    }
  }

  const { min, max } = clampLengths(
    typeof input.defaultMinLen === 'number' ? input.defaultMinLen : DEFAULT_SETTINGS.defaultMinLen,
    typeof input.defaultMaxLen === 'number' ? input.defaultMaxLen : DEFAULT_SETTINGS.defaultMaxLen,
  );

  return {
    transcriptionEngine: isOneOf(availableEngines(today), input.transcriptionEngine)
      ? input.transcriptionEngine
      : DEFAULT_SETTINGS.transcriptionEngine,
    ideasProvider: isOneOf(IDEAS_PROVIDERS, input.ideasProvider)
      ? input.ideasProvider
      : DEFAULT_SETTINGS.ideasProvider,
    apiKeys: textByProvider(input.apiKeys),
    models: textByProvider(input.models),
    defaultMinLen: min,
    defaultMaxLen: max,
    remoteAudioConfirmed,
  };
}
