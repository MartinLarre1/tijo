import { useState } from 'react';
import { Link, useRouteError } from 'react-router';
import { useT } from '@/i18n/use-t';
import { reportError } from '@/ui/lib/report-error';
import { usePageTitle } from '@/ui/lib/use-page-title';
import styles from './Page.module.css';

/**
 * Pantalla de error general (hace de "error boundary" de las rutas). Ofrece reintentar y copiar los
 * detalles técnicos. No envía nada a ningún lado.
 */
export function ErrorPage() {
  const t = useT();
  usePageTitle('pages.error');
  const error = useRouteError();
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function onCopy() {
    setCopyState((await reportError(error)) ? 'copied' : 'failed');
  }

  return (
    <div className={`container ${styles.center}`} role="alert">
      <h1 className={styles.title}>{t('error.title')}</h1>
      <p className="lead">{t('error.text')}</p>
      <div className={styles.actions}>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          {t('error.retry')}
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => void onCopy()}>
          {t('error.copy')}
        </button>
        <Link className="btn btn-secondary" to="/">
          {t('common.backHome')}
        </Link>
      </div>
      <p className="muted" role="status">
        {copyState === 'copied' ? t('error.copied') : null}
        {copyState === 'failed' ? t('error.copyError') : null}
        {copyState === 'idle' ? t('error.hint') : null}
      </p>
    </div>
  );
}
