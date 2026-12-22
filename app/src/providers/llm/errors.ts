// Fallos al hablar con un proveedor de IA, ya clasificados: la interfaz traduce `kind` a un mensaje humano
// (`ai.error.*` en i18n) y `detail` solo aparece en los detalles técnicos.

export const LLM_ERROR_KINDS = [
  /** Falta elegir proveedor o poner su clave. */
  'noKey',
  /** La clave no es válida (401, o 400 en Gemini). */
  'auth',
  /** La clave es válida pero no puede usar esto (403). */
  'permission',
  /** Sin saldo o sin cuota contratada: reintentar no sirve. */
  'billing',
  /** Demasiadas peticiones o tokens (429), incluso tras esperar. */
  'rateLimit',
  /** El servicio falló o está saturado (5xx), incluso tras reintentar. */
  'server',
  /** No se pudo conectar (sin internet, un bloqueador, la red del trabajo). */
  'network',
  'timeout',
  /** El modelo no existe o la cuenta no tiene acceso (404). */
  'model',
  /** La petición no cabe en los límites de la cuenta (413). */
  'tooLarge',
  /** El modelo se negó a responder. */
  'refusal',
  /** La respuesta no tiene la forma pedida. */
  'invalid',
  'badRequest',
] as const;
export type LlmErrorKind = (typeof LLM_ERROR_KINDS)[number];

export class LlmError extends Error {
  readonly kind: LlmErrorKind;
  readonly detail: string;
  constructor(kind: LlmErrorKind, detail = '') {
    super(detail ? `${kind}: ${detail}` : kind);
    this.name = 'LlmError';
    this.kind = kind;
    this.detail = detail;
  }
}
