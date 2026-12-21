import { Link } from 'react-router';
import { links } from '@/config';
import { useT } from '@/i18n/use-t';
import { Logo } from './Logo';
import styles from './Footer.module.css';

type Social = { name: string; url: string };

export function Footer() {
  const t = useT();
  // Los nombres de las redes son nombres propios: no se traducen.
  const socials: Social[] = [
    { name: 'YouTube', url: links.youtube },
    { name: 'Instagram', url: links.instagram },
    { name: 'TikTok', url: links.tiktok },
    { name: 'X', url: links.x },
  ];

  return (
    <footer className={styles.footer}>
      <div className={`container ${styles.grid}`}>
        <div className={styles.brandCol}>
          <Logo height={44} />
          <p className="muted">{t('footer.tagline')}</p>
        </div>

        <nav aria-label={t('common.footerNavigation')} className={styles.cols}>
          <div>
            <h2 className={styles.colTitle}>{t('footer.product')}</h2>
            <ul className={styles.list}>
              <li>
                <Link to="/app">{t('common.tryTijo')}</Link>
              </li>
              <li>
                <Link to={{ pathname: '/', hash: '#como-funciona' }}>{t('nav.how')}</Link>
              </li>
              <li>
                <Link to="/planes">{t('nav.plans')}</Link>
              </li>
            </ul>
          </div>
          <div>
            <h2 className={styles.colTitle}>{t('footer.help')}</h2>
            <ul className={styles.list}>
              <li>
                <Link to="/ayuda">{t('nav.help')}</Link>
              </li>
              <li>
                <Link to="/ayuda/diagnostico">{t('nav.diagnostics')}</Link>
              </li>
            </ul>
          </div>
          <div>
            <h2 className={styles.colTitle}>{t('footer.follow')}</h2>
            <ul className={styles.list}>
              {socials.map((social) => (
                <li key={social.name}>
                  {social.url ? (
                    <a href={social.url} target="_blank" rel="noopener noreferrer">
                      {social.name}
                      <span className="sr-only"> {t('common.opensInNewTab')}</span>
                    </a>
                  ) : (
                    <span className="muted">
                      {social.name} · {t('footer.soon')}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </nav>
      </div>

      <div className={`container ${styles.bottom}`}>
        <p className="muted">{t('footer.privacyLine')}</p>
        <p className="muted">{t('footer.copyright', { year: new Date().getFullYear() })}</p>
      </div>
    </footer>
  );
}
