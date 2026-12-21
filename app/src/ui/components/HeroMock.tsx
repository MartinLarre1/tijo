import { useT } from '@/i18n/use-t';
import styles from './HeroMock.module.css';

// Ilustración del producto: un video largo con momentos marcados y tres ideas con puntaje.
// Es un ejemplo fijo (no usa datos reales) y se expone como una sola imagen con descripción.

type IdeaId = 'a' | 'b' | 'c';

const IDEAS: readonly { id: IdeaId; score: number; left: number; best?: boolean }[] = [
  { id: 'a', score: 94, left: 16.8, best: true },
  { id: 'b', score: 87, left: 43.9 },
  { id: 'c', score: 81, left: 75.2 },
];

// Marcas atenuadas: dan a entender que hay más ideas repartidas por el video.
const OTHER_MOMENTS = [5, 27, 36, 58, 66, 88];

function ScoreRing({ score, best }: { score: number; best?: boolean }) {
  return (
    <svg className={styles.ring} viewBox="0 0 36 36" aria-hidden="true" focusable="false">
      <circle className={styles.ringTrack} cx="18" cy="18" r="15.9155" />
      <circle
        className={best ? styles.ringBest : styles.ringValue}
        cx="18"
        cy="18"
        r="15.9155"
        strokeDasharray={`${score} ${100 - score}`}
        transform="rotate(-90 18 18)"
      />
      <text className={styles.ringText} x="18" y="22" textAnchor="middle">
        {score}
      </text>
    </svg>
  );
}

export function HeroMock() {
  const t = useT();
  return (
    <figure className={styles.figure}>
      <div className={styles.card} role="img" aria-label={t('landing.mock.caption')}>
        <div className={styles.top}>
          <span className="mono">{t('landing.mock.file')}</span>
          <span className="mono">{t('landing.mock.duration')}</span>
        </div>

        <div className={styles.track}>
          {OTHER_MOMENTS.map((left) => (
            <span
              key={left}
              className={`${styles.mark} ${styles.markDim}`}
              style={{ left: `${left}%` }}
            />
          ))}
          {IDEAS.map((idea) => (
            <span
              key={idea.id}
              className={`${styles.mark} ${idea.best ? styles.markBest : ''}`}
              style={{ left: `${idea.left}%` }}
            />
          ))}
        </div>

        <ul className={styles.ideas}>
          {IDEAS.map((idea) => (
            <li key={idea.id} className={styles.idea}>
              <ScoreRing score={idea.score} best={idea.best} />
              <div>
                <p className={styles.ideaTitle}>{t(`landing.mock.${idea.id}.title`)}</p>
                <p className={styles.meta}>
                  <span className={`mono ${styles.time}`}>{t(`landing.mock.${idea.id}.time`)}</span>
                  <span className="chip">{t(`landing.mock.${idea.id}.tag`)}</span>
                  {idea.best ? <span className={styles.best}>{t('landing.mock.best')}</span> : null}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <figcaption className={styles.caption} aria-hidden="true">
        {t('landing.mock.caption')}
      </figcaption>
    </figure>
  );
}
