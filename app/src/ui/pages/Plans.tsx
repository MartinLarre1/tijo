import { useT } from '@/i18n/use-t';
import { PLANS } from '@/plans/plans';
import { getLimits } from '@/plans/limits';
import { usePageTitle } from '@/ui/lib/use-page-title';
import styles from './Page.module.css';

/** Página informativa: no hay botón de pago ni cuentas. Lee los datos de src/plans/. */
export function Component() {
  const t = useT();
  usePageTitle('pages.plans');
  const limits = getLimits();

  const facts = [
    { id: 'projects', value: String(limits.maxProjects) },
    { id: 'minutes', value: t('plans.limits.minutesValue', { n: limits.maxVideoMinutes }) },
    { id: 'ideas', value: String(limits.maxIdeasPerProject) },
    { id: 'render', value: limits.renderClips ? t('plans.limits.yes') : t('plans.limits.no') },
  ] as const;

  return (
    <div className={`container ${styles.page}`}>
      <header className={styles.head}>
        <h1 className={styles.title}>{t('plans.title')}</h1>
        <p className="lead">{t('plans.intro')}</p>
      </header>

      <ul className={styles.plans}>
        {PLANS.map((plan) => (
          <li
            key={plan.id}
            className={`card ${styles.plan} ${plan.active ? styles.planActive : ''}`}
          >
            <div className={styles.planTop}>
              <h2 className={styles.planName}>{plan.name}</h2>
              <span className={plan.active ? styles.statusActive : styles.statusSoon}>
                {plan.active ? t('plans.status.active') : t('plans.status.soon')}
              </span>
            </div>
            <p className={styles.price}>{t(plan.priceLabel)}</p>
            <p className="muted">{t(`plans.description.${plan.id}`)}</p>
          </li>
        ))}
      </ul>

      <section className={styles.narrow} aria-labelledby="limits-title">
        <h2 id="limits-title" className={styles.sectionTitle}>
          {t('plans.limits.title')}
        </h2>
        <dl className={styles.facts}>
          {facts.map((fact) => (
            <div key={fact.id} className={styles.fact}>
              <dt>{t(`plans.limits.${fact.id}`)}</dt>
              <dd className={styles.factValue}>{fact.value}</dd>
            </div>
          ))}
        </dl>
        <p className={`muted ${styles.explain}`}>{t('plans.limits.explain')}</p>
      </section>
    </div>
  );
}
