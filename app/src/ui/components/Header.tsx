import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { LOCALE_NAMES, LOCALES, parseLocale } from '@/i18n';
import { useT } from '@/i18n/use-t';
import { usePreferences, useResolvedTheme } from '@/ui/state/preferences';
import { CloseIcon, MenuIcon, MoonIcon, SunIcon } from './icons';
import { Logo } from './Logo';
import styles from './Header.module.css';

export function Header() {
  const t = useT();
  const location = useLocation();
  const resolvedTheme = useResolvedTheme();
  const locale = usePreferences((state) => state.locale);
  const setTheme = usePreferences((state) => state.setTheme);
  const setLocale = usePreferences((state) => state.setLocale);
  const menuButton = useRef<HTMLButtonElement>(null);

  // El menú móvil se "cierra solo" al navegar: guardamos en qué navegación se abrió (location.key
  // cambia en cada una), así no hace falta un efecto que lo reinicie.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const menuOpen = openedAt === location.key;

  // Escape cierra el menú y devuelve el foco al botón. El listener solo existe mientras está abierto.
  useEffect(() => {
    if (!menuOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setOpenedAt(null);
      menuButton.current?.focus();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const isDark = resolvedTheme === 'dark';

  return (
    <header className={styles.header}>
      <div className={`container ${styles.bar}`}>
        <Link to="/" className={styles.brand} aria-label={t('common.homeLink')}>
          <Logo height={38} />
        </Link>

        <nav
          id="site-nav"
          aria-label={t('common.mainNavigation')}
          className={`${styles.nav} ${menuOpen ? styles.navOpen : ''}`}
        >
          <ul className={styles.links}>
            <li>
              <Link className={styles.link} to={{ pathname: '/', hash: '#como-funciona' }}>
                {t('nav.how')}
              </Link>
            </li>
            <li>
              <NavLink className={styles.link} to="/ayuda" end>
                {t('nav.help')}
              </NavLink>
            </li>
            <li className={styles.navCta}>
              <Link className="btn btn-primary" to="/app">
                {t('common.tryTijo')}
              </Link>
            </li>
          </ul>
        </nav>

        <div className={styles.actions}>
          {/* Cerrada siempre dice "Idioma": el actual se marca dentro de la lista. */}
          <select
            className={`icon-btn ${styles.language}`}
            aria-label={t('common.language')}
            value=""
            onChange={(event) => setLocale(parseLocale(event.target.value, locale))}
          >
            <option value="" disabled hidden>
              {t('common.language')}
            </option>
            {LOCALES.map((code) => (
              <option key={code} value={code} lang={code}>
                {code === locale ? `${LOCALE_NAMES[code]} ✓` : LOCALE_NAMES[code]}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            aria-label={isDark ? t('common.themeToLight') : t('common.themeToDark')}
          >
            {isDark ? <SunIcon /> : <MoonIcon />}
          </button>
          <Link className={`btn btn-primary ${styles.actionsCta}`} to="/app">
            {t('common.tryTijo')}
          </Link>
          <button
            ref={menuButton}
            type="button"
            className={`icon-btn ${styles.menuButton}`}
            aria-expanded={menuOpen}
            aria-controls="site-nav"
            aria-label={menuOpen ? t('common.closeMenu') : t('common.openMenu')}
            onClick={() => setOpenedAt(menuOpen ? null : location.key)}
          >
            {menuOpen ? <CloseIcon /> : <MenuIcon />}
          </button>
        </div>
      </div>
    </header>
  );
}
