// Razones y etiquetas de las ideas generadas por reglas. Se guardan como CÓDIGOS con prefijo "@" y la
// interfaz los traduce (`reasons.hook.question`, `tags.question`...). Un texto sin "@" es texto libre
// (por ejemplo, el que escriba un modelo de IA en la Fase 7) y se muestra tal cual.

export const CODE_PREFIX = '@';

export const REASON_CODES = [
  'hook.question',
  'hook.claim',
  'hook.number',
  'density.high',
  'number.concrete',
  'closing.conclusion',
  'closing.question',
  'boundary.clean',
  'pace.steady',
  'speech.clean',
  'autonomy.standalone',
  'duration.ideal',
] as const;

export const TAG_CODES = ['question', 'claim', 'number', 'conclusion', 'list'] as const;

export type ReasonCode = (typeof REASON_CODES)[number];
export type TagCode = (typeof TAG_CODES)[number];

export const asCode = (code: ReasonCode | TagCode): string => `${CODE_PREFIX}${code}`;
export const isCode = (value: string): boolean => value.startsWith(CODE_PREFIX);
export const codeOf = (value: string): string =>
  isCode(value) ? value.slice(CODE_PREFIX.length) : value;

export const isReasonCode = (value: string): value is ReasonCode =>
  (REASON_CODES as readonly string[]).includes(value);
export const isTagCode = (value: string): value is TagCode =>
  (TAG_CODES as readonly string[]).includes(value);
