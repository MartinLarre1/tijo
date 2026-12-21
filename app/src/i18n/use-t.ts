import { useCallback } from 'react';
import { usePreferences } from '@/ui/state/preferences';
import { translate, type Locale, type MessageKey, type MessageVars } from './index';

export type TFunction = (key: MessageKey, vars?: MessageVars) => string;

/** Devuelve `t()` ligada al idioma actual; los componentes se vuelven a pintar al cambiarlo. */
export function useT(): TFunction {
  const locale = usePreferences((state) => state.locale);
  return useCallback((key, vars) => translate(locale, key, vars), [locale]);
}

export function useLocale(): Locale {
  return usePreferences((state) => state.locale);
}
