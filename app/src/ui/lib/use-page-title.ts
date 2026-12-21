import { useEffect } from 'react';
import type { MessageKey } from '@/i18n';
import { useT } from '@/i18n/use-t';

/** Pone el título de la pestaña. Sin clave, usa el título completo de la landing. */
export function usePageTitle(key: MessageKey | null): void {
  const t = useT();
  useEffect(() => {
    document.title = key ? `${t(key)} · Tijo` : t('meta.title');
  }, [key, t]);
}
