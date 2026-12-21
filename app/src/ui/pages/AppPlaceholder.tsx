import { Link } from 'react-router';
import { useT } from '@/i18n/use-t';
import { BrowserNotice } from '@/ui/components/BrowserNotice';
import { usePageTitle } from '@/ui/lib/use-page-title';
import styles from './Page.module.css';

// TODO(fase 2): aquí van la lista de proyectos (/app), el nuevo proyecto (/app/nuevo) y los ajustes (/app/ajustes).
// Mientras tanto, toda ruta /app/* muestra esta pantalla provisional en lugar de un enlace roto.
export function Component() {
  const t = useT();
  usePageTitle('pages.app');
  return (
    <div className={`container ${styles.center}`}>
      <h1 className={styles.title}>{t('app.placeholder.title')}</h1>
      <p className="lead">{t('app.placeholder.text')}</p>
      {/* Después del <h1>: el aviso lleva su propio <h2>, que no puede ir antes del título de la página. */}
      <BrowserNotice />
      <p className="muted">{t('app.placeholder.soon')}</p>
      <Link className="btn btn-primary" to="/">
        {t('common.backHome')}
      </Link>
    </div>
  );
}
