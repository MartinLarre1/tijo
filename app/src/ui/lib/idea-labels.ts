// Traduce las razones y etiquetas de una idea. Las que genera el modo por reglas se guardan como códigos con
// prefijo "@" (ver core/reasons.ts) y aquí se vuelven texto en el idioma de la interfaz. Un texto sin "@"
// (por ejemplo, el que escriba un modelo de IA) se muestra tal cual.

import { codeOf, isCode, isReasonCode, isTagCode } from '@/core/reasons';
import type { TFunction } from '@/i18n/use-t';

export function reasonLabel(t: TFunction, value: string): string {
  if (!isCode(value)) return value;
  const code = codeOf(value);
  return isReasonCode(code) ? t(`reasons.${code}`) : code;
}

export function tagLabel(t: TFunction, value: string): string {
  if (!isCode(value)) return value;
  const code = codeOf(value);
  return isTagCode(code) ? t(`tags.${code}`) : code;
}
