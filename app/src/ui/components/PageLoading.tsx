import { useT } from '@/i18n/use-t';
import styles from '@/ui/pages/Page.module.css';

/** Lo que se ve dentro del marco (con encabezado y pie) mientras llega el código de la página. */
export function PageLoading() {
  const t = useT();
  return (
    <p className={`container muted ${styles.loading}`} role="status">
      {t('common.loading')}
    </p>
  );
}
