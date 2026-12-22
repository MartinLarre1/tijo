// Proveedores de IA y sus modelos. ES EL ARCHIVO QUE HAY QUE TOCAR cuando un proveedor saca o retira un modelo:
// el primero de cada lista es el que se usa por defecto. Precios en dólares por millón de tokens, solo para
// ESTIMAR el costo en pantalla (verificados el 2026-12-22 en las páginas oficiales de cada proveedor).

import type { ProviderId, RemoteTranscription, Settings } from '@/core/settings';

export type AiModel = {
  id: string;
  label: string;
  inputPrice: number;
  outputPrice: number;
};

export type AiProviderInfo = {
  /** Nombre propio: no se traduce. */
  name: string;
  /** Origen al que se conecta el navegador. Tiene que estar en `connect-src` (public/_headers); hay una prueba. */
  origin: string;
  /** ¿Tiene capa gratuita? (con límites que cambian). */
  freeTier: boolean;
  /** Minutos de video por petición. */
  blockMinutes: number;
  /** Tope de tokens de salida por petición (incluye lo que el modelo "piensa"). */
  maxOutputTokens: number;
  models: readonly [AiModel, ...AiModel[]];
};

export const AI_PROVIDERS: Record<ProviderId, AiProviderInfo> = {
  anthropic: {
    name: 'Anthropic',
    origin: 'https://api.anthropic.com',
    freeTier: false,
    blockMinutes: 12,
    maxOutputTokens: 16000,
    models: [
      { id: 'claude-opus-5-6', label: 'Claude Opus 5.6', inputPrice: 4, outputPrice: 20 },
      { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6', inputPrice: 2, outputPrice: 10 },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', inputPrice: 0.1, outputPrice: 0.5 },
    ],
  },
  openai: {
    name: 'OpenAI',
    origin: 'https://api.openai.com',
    freeTier: false,
    blockMinutes: 12,
    maxOutputTokens: 16000,
    models: [
      { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', inputPrice: 1, outputPrice: 5 },
      { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', inputPrice: 2, outputPrice: 10 },
      { id: 'gpt-6-luna', label: 'GPT-6 Luna', inputPrice: 0.1, outputPrice: 0.5 },
    ],
  },
  gemini: {
    name: 'Google Gemini',
    origin: 'https://generativelanguage.googleapis.com',
    freeTier: true,
    blockMinutes: 12,
    maxOutputTokens: 16000,
    models: [
      // Precio desde el 2027-01-01 (hasta entonces, la mitad).
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', inputPrice: 1.5, outputPrice: 7.5 },
      {
        id: 'gemini-3.5-flash-lite',
        label: 'Gemini 3.5 Flash-Lite',
        inputPrice: 0.3,
        outputPrice: 2.5,
      },
    ],
  },
  groq: {
    name: 'Groq',
    origin: 'https://api.groq.com',
    freeTier: true,
    // El límite base de Groq es de 8000 tokens por minuto y cuenta también la salida reservada: con bloques más
    // largos o un tope de salida mayor, una sola petición ya no cabría.
    blockMinutes: 8,
    maxOutputTokens: 3500,
    models: [
      { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', inputPrice: 0.33, outputPrice: 0.71 },
      { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B', inputPrice: 0.17, outputPrice: 0.36 },
    ],
  },
};

/** Modelos de transcripción remota. Los dos devuelven tiempos POR PALABRA, imprescindibles para cortar clips. */
export const REMOTE_WHISPER: Record<RemoteTranscription, { model: string; path: string }> = {
  groq: { model: 'whisper-large-v3-turbo', path: '/openai/v1/audio/transcriptions' },
  // OpenAI retira `whisper-1` el 2027-02-26 y su reemplazo (`gpt-transcribe`) no da tiempos por palabra.
  // TODO(fase 9): si para entonces no hay otro modelo con tiempos por palabra, quitar este motor.
  openai: { model: 'whisper-1', path: '/v1/audio/transcriptions' },
};

/** El modelo elegido, o el primero de la lista si no eligió ninguno o el que guardó ya no existe. */
export function modelFor(provider: ProviderId, settings: Pick<Settings, 'models'>): AiModel {
  const { models } = AI_PROVIDERS[provider];
  return models.find((model) => model.id === settings.models[provider]) ?? models[0];
}

export type AiTarget = { provider: ProviderId; model: AiModel; apiKey: string };

/** Con qué proveedor, modelo y clave se pedirían ideas; null si falta elegir proveedor o poner su clave. */
export function aiTarget(settings: Settings): AiTarget | null {
  const provider = settings.ideasProvider;
  if (provider === 'heuristic') return null;
  const apiKey = settings.apiKeys[provider];
  return apiKey ? { provider, model: modelFor(provider, settings), apiKey } : null;
}
