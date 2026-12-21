import { useT } from '@/i18n/use-t';
import styles from '@/ui/pages/Ideas.module.css';

const RADIUS = 18;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

type Props = { score: number; best?: boolean };

/** Anillo con el puntaje (0 a 100). La mejor idea lleva el acento esmeralda; el resto, dorado. */
export function ScoreRing({ score, best = false }: Props) {
  const t = useT();
  const value = Math.min(100, Math.max(0, Math.round(score)));
  return (
    <span
      className={styles.ring}
      data-best={best ? 'true' : undefined}
      role="img"
      aria-label={t('ideas.score', { score: value })}
    >
      <svg viewBox="0 0 44 44" width="52" height="52" aria-hidden="true" focusable="false">
        <circle className={styles.ringTrack} cx="22" cy="22" r={RADIUS} />
        <circle
          className={styles.ringValue}
          cx="22"
          cy="22"
          r={RADIUS}
          strokeDasharray={`${(value / 100) * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
          transform="rotate(-90 22 22)"
        />
      </svg>
      <span className={styles.ringText} aria-hidden="true">
        {value}
      </span>
    </span>
  );
}
