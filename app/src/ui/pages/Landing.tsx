import { Link } from 'react-router';
import { useT } from '@/i18n/use-t';
import { getLimits } from '@/plans/limits';
import { Faq, type FaqId } from '@/ui/components/Faq';
import { HeroMock } from '@/ui/components/HeroMock';
import {
  ArrowRightIcon,
  DownloadIcon,
  EyeOffIcon,
  KeyIcon,
  LockIcon,
  ShieldIcon,
  UploadIcon,
  WaveformIcon,
} from '@/ui/components/icons';
import { Logo } from '@/ui/components/Logo';
import { usePageTitle } from '@/ui/lib/use-page-title';
import styles from './Landing.module.css';

const STEPS = [
  { id: 'step1', icon: <UploadIcon size={24} /> },
  { id: 'step2', icon: <WaveformIcon size={24} /> },
  { id: 'step3', icon: <DownloadIcon size={24} /> },
] as const;

const EDITORS = ['premiere', 'resolve', 'finalcut', 'capcut'] as const;

const PRIVACY = [
  { id: 'p1', icon: <LockIcon size={24} /> },
  { id: 'p2', icon: <EyeOffIcon size={24} /> },
  { id: 'p3', icon: <KeyIcon size={24} /> },
  { id: 'p4', icon: <ShieldIcon size={24} /> },
] as const;

const FAQ_IDS: readonly FaqId[] = ['formats', 'slow', 'privacy', 'free', 'browser', 'xml'];

export function Landing() {
  const t = useT();
  const limits = getLimits();
  usePageTitle(null);

  return (
    <>
      <section className={styles.hero} aria-labelledby="hero-title">
        <div className={`container ${styles.heroGrid}`}>
          <div className={styles.heroText}>
            <Logo height={72} />
            <h1 id="hero-title" className={`display ${styles.heroTitle}`}>
              {t('landing.hero.title')}
            </h1>
            <p className={`lead ${styles.heroLead}`}>{t('landing.hero.subtitle')}</p>
            <div className={styles.heroActions}>
              <Link className="btn btn-primary btn-lg" to="/app">
                {t('landing.hero.ctaPrimary')}
                <ArrowRightIcon />
              </Link>
              <Link className="btn btn-secondary btn-lg" to={{ hash: '#como-funciona' }}>
                {t('landing.hero.ctaSecondary')}
              </Link>
            </div>
            <p className={`muted ${styles.heroNote}`}>{t('landing.hero.note')}</p>
          </div>
          <HeroMock />
        </div>
      </section>

      <section id="como-funciona" className={styles.section} aria-labelledby="how-title">
        <div className="container">
          <div className={styles.sectionHead}>
            <h2 id="how-title" className="display display-md">
              {t('landing.how.title')}
            </h2>
            <p className="lead">{t('landing.how.lead')}</p>
          </div>
          <ol className={styles.steps}>
            {STEPS.map((step, index) => (
              <li key={step.id} className={`card ${styles.step}`}>
                <div className={styles.stepTop}>
                  <span className={styles.stepIcon}>{step.icon}</span>
                  <span className={`mono ${styles.stepNum}`}>{`0${index + 1}`}</span>
                </div>
                <h3 className={styles.cardTitle}>{t(`landing.how.${step.id}.title`)}</h3>
                <p className="muted">{t(`landing.how.${step.id}.text`)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section
        className={`${styles.section} ${styles.sectionDeep}`}
        aria-labelledby="exports-title"
      >
        <div className="container">
          <div className={styles.sectionHead}>
            <h2 id="exports-title" className="display display-md">
              {t('landing.exports.title')}
            </h2>
            <p className="lead">{t('landing.exports.lead')}</p>
          </div>
          <ul className={styles.editors}>
            {EDITORS.map((editor) => (
              <li key={editor} className={`card ${styles.editor}`}>
                <h3 className={styles.cardTitle}>{t(`landing.exports.${editor}.name`)}</h3>
                <p className="muted">{t(`landing.exports.${editor}.detail`)}</p>
              </li>
            ))}
          </ul>
          <p className={`muted ${styles.note}`}>{t('landing.exports.note')}</p>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="privacy-title">
        <div className="container">
          <div className={styles.sectionHead}>
            <h2 id="privacy-title" className="display display-md">
              {t('landing.privacy.title')}
            </h2>
            <p className="lead">{t('landing.privacy.lead')}</p>
          </div>
          <ul className={styles.privacy}>
            {PRIVACY.map((item) => (
              <li key={item.id} className={styles.privacyItem}>
                <span className={styles.privacyIcon}>{item.icon}</span>
                <div>
                  <h3 className={styles.cardTitle}>{t(`landing.privacy.${item.id}.title`)}</h3>
                  <p className="muted">{t(`landing.privacy.${item.id}.text`)}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={styles.sectionTight} aria-labelledby="beta-title">
        <div className="container">
          <div className={styles.band}>
            <div className={styles.bandText}>
              <h2 id="beta-title" className="display display-md">
                {t('landing.beta.title')}
              </h2>
              <p>
                {t('landing.beta.text', {
                  projects: limits.maxProjects,
                  minutes: limits.maxVideoMinutes,
                  ideas: limits.maxIdeasPerProject,
                })}
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="faq-title">
        <div className={`container ${styles.faqWrap}`}>
          <h2 id="faq-title" className="display display-md">
            {t('landing.faq.title')}
          </h2>
          <Faq ids={FAQ_IDS} />
        </div>
      </section>

      <section className={`${styles.section} ${styles.final}`} aria-labelledby="final-title">
        <div className={`container ${styles.finalInner}`}>
          <h2 id="final-title" className="display display-md">
            {t('landing.final.title')}
          </h2>
          <Link className="btn btn-primary btn-lg" to="/app">
            {t('landing.final.cta')}
            <ArrowRightIcon />
          </Link>
        </div>
      </section>
    </>
  );
}
