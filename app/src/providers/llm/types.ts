// Contrato de un modelo de lenguaje: recibe texto y devuelve un JSON (como texto) con la forma del esquema.
// Agregar un proveedor es crear un archivo como `groq.ts`, sumarlo a `index.ts` y a `providers/models.ts`.

import type { HttpContext } from './http';

export type LlmMessage = { role: 'user' | 'assistant'; content: string };

export type LlmRequest = {
  system: string;
  messages: readonly LlmMessage[];
  /** JSON Schema con todos los campos obligatorios y `additionalProperties: false` (lo exigen los modos estrictos). */
  schema: { name: string; schema: Record<string, unknown> };
  signal?: AbortSignal;
  onWait?: (seconds: number) => void;
};

export interface LlmClient {
  /** Texto de la respuesta. Lanza `LlmError` (o `AbortError` si se canceló). El JSON lo valida quien llama. */
  complete(request: LlmRequest): Promise<string>;
  /** Comprueba la clave y el acceso al modelo sin gastar tokens. Lanza `LlmError` si algo no va. */
  check(options?: { signal?: AbortSignal }): Promise<void>;
}

export type LlmConfig = Pick<HttpContext, 'apiKey' | 'fetchFn' | 'sleep'> & {
  model: string;
  maxOutputTokens: number;
};

export type LlmFactory = (config: LlmConfig) => LlmClient;
