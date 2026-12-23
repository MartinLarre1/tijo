import { Link } from 'react-router';
import { links } from '@/config';
import { useT } from '@/i18n/use-t';
import { Faq, type FaqId } from '@/ui/components/Faq';
import { usePageTitle } from '@/ui/lib/use-page-title';
import styles from './Page.module.css';

const FAQ_IDS: readonly FaqId[] = [
  'formats',
  'slow',
  'privacy',
  'aiKeys',
  'xml',
  'memory',
  'browser',
  'free',
];
const STEPS = ['step1', 'step2', 'step3'] as const;

export function Component() {
  const t = useT();
  usePageTitle('pages.help');

  return (
    <div className={`container ${styles.page}`}>
      <header className={styles.head}>
        <h1 className={styles.title}>{t('help.title')}</h1>
        <p className="lead">{t('help.intro')}</p>
      </header>

      <section className={styles.narrow} aria-labelledby="start-title">
        <h2 id="start-title" className={styles.sectionTitle}>
          {t('help.start.title')}
        </h2>
        <ol className={styles.startSteps}>
          {STEPS.map((step) => (
            <li key={step} className={styles.startStep}>
              {t(`help.start.${step}`)}
            </li>
          ))}
        </ol>
      </section>

      <section className={styles.narrow} aria-labelledby="faq-title">
        <h2 id="faq-title" className={styles.sectionTitle}>
          {t('help.faq.title')}
        </h2>
        <Faq ids={FAQ_IDS} />
      </section>

      <section className={`card ${styles.narrow} ${styles.linkCard}`} aria-labelledby="diag-title">
        <h2 id="diag-title" className={styles.sectionTitle}>
          {t('help.diagnostics.title')}
        </h2>
        <p className="muted">{t('help.diagnostics.text')}</p>
        <Link className="btn btn-secondary" to="/ayuda/diagnostico">
          {t('help.diagnostics.link')}
        </Link>
      </section>

      {/* Sin un enlace para reportar no hay dónde mandar el problema: la tarjeta no se muestra. */}
      {links.report ? (
        <section
          className={`card ${styles.narrow} ${styles.linkCard}`}
          aria-labelledby="report-title"
        >
          <h2 id="report-title" className={styles.sectionTitle}>
            {t('help.report.title')}
          </h2>
          <p className="muted">{t('help.report.text')}</p>
          <a
            className="btn btn-secondary"
            href={links.report}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('help.report.link')}
            <span className="sr-only"> {t('common.opensInNewTab')}</span>
          </a>
        </section>
      ) : null}
    </div>
  );
}
