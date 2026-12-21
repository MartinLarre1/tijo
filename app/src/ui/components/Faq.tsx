import { useT } from '@/i18n/use-t';
import { ChevronDownIcon } from './icons';
import { RichText } from './RichText';
import styles from './Faq.module.css';

export type FaqId =
  'formats' | 'slow' | 'privacy' | 'free' | 'browser' | 'xml' | 'aiKeys' | 'memory';

/**
 * Preguntas frecuentes con <details>/<summary>: accesible y operable con teclado sin JavaScript extra.
 * Las respuestas pueden llevar enlaces `[texto](url)`.
 */
export function Faq({ ids }: { ids: readonly FaqId[] }) {
  const t = useT();
  return (
    <div className={styles.list}>
      {ids.map((id) => (
        <details key={id} className={styles.item}>
          <summary className={styles.question}>
            <span>{t(`faq.${id}.q`)}</span>
            <span className={styles.chevron}>
              <ChevronDownIcon />
            </span>
          </summary>
          <p className={styles.answer}>
            <RichText text={t(`faq.${id}.a`)} />
          </p>
        </details>
      ))}
    </div>
  );
}
