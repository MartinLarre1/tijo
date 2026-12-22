// Una petición a un proveedor de IA: espera y reintenta cuando tiene sentido, y convierte los fallos en `LlmError`.
//
// PRIVACIDAD: la clave viaja solo en una cabecera, directo del navegador al proveedor (nunca en la URL ni por un
// servidor de Tijo), y se tacha de cualquier mensaje de error antes de guardarlo o mostrarlo.

import { LlmError, type LlmErrorKind } from './errors';

export type HttpContext = {
  apiKey: string;
  signal?: AbortSignal;
  /** Avisa que hay que esperar (límite de uso o servicio saturado) antes de reintentar. */
  onWait?: (seconds: number) => void;
  /** Solo para las pruebas. */
  fetchFn?: typeof fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

const MAX_ATTEMPTS = 4;
/** Si el proveedor pide esperar más que esto (por ejemplo, un límite diario), se deja de insistir. */
const MAX_WAIT_SECONDS = 65;
const TIMEOUT_MS = 180_000;
/** Espera (s) antes de cada reintento cuando el proveedor no dice cuánto. */
const BACKOFF: Partial<Record<LlmErrorKind, readonly number[]>> = {
  rateLimit: [5, 15, 40],
  server: [1, 3, 9],
  network: [1, 3],
};

const abortError = () => new DOMException('Cancelado', 'AbortError');

export function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Quita la clave (entera o a medias: algunos proveedores repiten una parte) del texto de un error. */
export function redact(text: string, apiKey: string): string {
  const whole = apiKey === '' ? text : text.split(apiKey).join('[clave]');
  return whole.replace(/\b(sk-|gsk_|AIza|AQ\.)[\w*.-]+/g, '[clave]').slice(0, 500);
}

export function classify(status: number, body: string): LlmErrorKind {
  if (status === 401 || (status === 400 && /API_KEY_INVALID|api key not valid/i.test(body)))
    return 'auth';
  // Ojo: el 429 normal de Gemini también habla de "billing"; solo `insufficient_quota` (OpenAI) es falta de saldo.
  if (
    status === 402 ||
    /insufficient_quota/.test(body) ||
    (status === 400 && /credit balance/i.test(body))
  )
    return 'billing';
  if (status === 403) return 'permission';
  if (status === 404) return 'model';
  if (status === 413) return 'tooLarge';
  if (status === 429) return 'rateLimit';
  if (status === 408 || status >= 500) return 'server';
  return 'badRequest';
}

/**
 * Cuántos segundos pide esperar el proveedor. Un navegador no siempre puede leer la cabecera `retry-after` (el
 * proveedor tiene que exponerla por CORS), así que también se busca en el mensaje: Groq dice "try again in 7.66s"
 * y Gemini manda `"retryDelay": "17s"`.
 */
export function retryHint(headers: Headers, body: string): number | null {
  const header = Number(headers.get('retry-after') ?? NaN);
  if (Number.isFinite(header) && header >= 0) return header;
  const delay = /"retryDelay"\s*:\s*"([\d.]+)s"/.exec(body);
  if (delay) return Number(delay[1]);
  const text = /try again in (?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)(ms|s))?/i.exec(body);
  if (!text || (!text[1] && !text[2] && !text[3])) return null;
  const last = Number(text[3] ?? 0) / (text[4] === 'ms' ? 1000 : 1);
  return Number(text[1] ?? 0) * 3600 + Number(text[2] ?? 0) * 60 + last;
}

async function attempt(url: string, init: RequestInit, context: HttpContext): Promise<unknown> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const signal = context.signal ? AbortSignal.any([context.signal, timeout]) : timeout;
  try {
    const response = await (context.fetchFn ?? fetch)(url, {
      ...init,
      signal,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
    });
    const body = await response.text();
    if (!response.ok) {
      const kind = classify(response.status, body);
      const error = new LlmError(kind, `HTTP ${response.status} ${redact(body, context.apiKey)}`);
      throw Object.assign(error, { waitSeconds: retryHint(response.headers, body) });
    }
    try {
      return JSON.parse(body) as unknown;
    } catch {
      throw new LlmError('server', 'La respuesta no es JSON');
    }
  } catch (error) {
    if (context.signal?.aborted) throw abortError();
    if (error instanceof LlmError) throw error;
    if (timeout.aborted) throw new LlmError('timeout');
    throw new LlmError(
      'network',
      redact(error instanceof Error ? error.message : String(error), context.apiKey),
    );
  }
}

export async function requestJson(
  url: string,
  init: RequestInit,
  context: HttpContext,
): Promise<unknown> {
  const sleep = context.sleep ?? wait;
  for (let tries = 1; ; tries += 1) {
    if (context.signal?.aborted) throw abortError();
    try {
      return await attempt(url, init, context);
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      const backoff = BACKOFF[error.kind]?.[tries - 1];
      if (backoff === undefined || tries >= MAX_ATTEMPTS) throw error;
      const asked = (error as LlmError & { waitSeconds?: number | null }).waitSeconds;
      if (typeof asked === 'number' && asked > MAX_WAIT_SECONDS) throw error;
      // Medio segundo de margen: el reloj del proveedor y el nuestro no coinciden.
      const seconds = typeof asked === 'number' ? asked + 0.5 : backoff;
      context.onWait?.(Math.ceil(seconds));
      await sleep(seconds * 1000, context.signal);
    }
  }
}
