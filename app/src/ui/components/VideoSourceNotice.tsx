import { ACCEPT_MEDIA } from '@/core/files';
import { useT } from '@/i18n/use-t';
import type { VideoSource } from '@/ui/lib/use-video-source';
import styles from '@/ui/pages/Ideas.module.css';

type Props = {
  source: VideoSource;
  /** Qué decir en un proyecto sin video. */
  noneText: string;
  onReconnect: () => void;
  onPick: (file: File) => void;
};

/** Por qué todavía no se ve el video y cómo volver a abrirlo. Con el video listo no muestra nada. */
export function VideoSourceNotice({ source, noneText, onReconnect, onPick }: Props) {
  const t = useT();
  switch (source.status) {
    case 'ready':
      return null;
    case 'none':
      return <p className="muted">{noneText}</p>;
    case 'loading':
      return <p role="status">{t('video.loading')}</p>;
    case 'needsPermission':
      return (
        <div className={styles.videoNotice}>
          <p>{t('video.needsPermission')}</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={onReconnect}>
            {t('video.reconnect')}
          </button>
        </div>
      );
    default:
      return (
        <div className={styles.videoNotice}>
          <p>{t(`video.${source.status}`)}</p>
          <label className="field-label" htmlFor="video-pick">
            {t('video.pick')}
          </label>
          <input
            id="video-pick"
            className="field"
            type="file"
            accept={ACCEPT_MEDIA}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onPick(file);
            }}
          />
          {source.status === 'denied' ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onReconnect}>
              {t('video.reconnect')}
            </button>
          ) : null}
        </div>
      );
  }
}
