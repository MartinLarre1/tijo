import { Link } from 'react-router';
import { useT } from '@/i18n/use-t';
import { usePageTitle } from '@/ui/lib/use-page-title';
import styles from './Page.module.css';

export function Component() {
  const t = useT();
  usePageTitle('pages.notFound');
  return (
    <div className={`container ${styles.center}`}>
      <p className={styles.code} aria-hidden="true">
        404
      </p>
      <h1 className={styles.title}>{t('notFound.title')}</h1>
      <p className="lead">{t('notFound.text')}</p>
      <Link className="btn btn-primary" to="/">
        {t('common.backHome')}
      </Link>
    </div>
  );
}
