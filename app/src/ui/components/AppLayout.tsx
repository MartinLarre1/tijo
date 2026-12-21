import { NavLink, Outlet } from 'react-router';
import { useT } from '@/i18n/use-t';
import { BrowserNotice } from './BrowserNotice';
import styles from './AppLayout.module.css';

/** Marco de todas las pantallas de `/app`: pestañas de navegación y aviso de navegador. */
export function Component() {
  const t = useT();
  return (
    <div className={`container ${styles.page}`}>
      <nav aria-label={t('app.nav.label')} className={styles.tabs}>
        <NavLink to="/app" end className={styles.tab}>
          {t('app.nav.projects')}
        </NavLink>
        <NavLink to="/app/nuevo" className={styles.tab}>
          {t('app.nav.new')}
        </NavLink>
        <NavLink to="/app/ajustes" className={styles.tab}>
          {t('app.nav.settings')}
        </NavLink>
      </nav>
      <BrowserNotice />
      <Outlet />
    </div>
  );
}
