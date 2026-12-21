import { useImperativeHandle, useEffect, useRef, useState, type Ref } from 'react';
import { ACCEPT_MEDIA } from '@/core/files';
import { formatTimecode } from '@/core/format';
import { isDiscarded } from '@/core/idea-actions';
import type { Idea, Segment } from '@/core/types';
import { segmentsToVtt } from '@/core/vtt';
import { useT } from '@/i18n/use-t';
import type { VideoSource } from '@/ui/lib/use-video-source';
import styles from '@/ui/pages/Ideas.module.css';

/** Lo que la pantalla de ideas puede pedirle al reproductor. */
export type VideoPanelHandle = {
  /** Va al inicio de la idea y reproduce hasta su final. */
  preview: (idea: Idea) => void;
  /** Va a un instante sin reproducir. */
  seek: (time: number) => void;
  togglePlay: () => void;
};

type Props = {
  ref?: Ref<VideoPanelHandle>;
  source: VideoSource;
  onReconnect: () => void;
  onPick: (file: File) => void;
  ideas: readonly Idea[];
  activeId: string | null;
  bestId: string | undefined;
  duration: number;
  segments: readonly Segment[] | undefined;
  language: string;
  timingsEstimated: boolean;
  onSelectIdea: (id: string) => void;
};

/** Cuántas filas de transcripción se pintan antes y después de la actual (ventana de ~40). */
const ROWS_BEFORE = 8;
const ROWS_AFTER = 32;

const rangeOf = (idea: Idea) => ({
  start: idea.edits?.start ?? idea.start,
  end: idea.edits?.end ?? idea.end,
});

/** Índice del último segmento que empezó en `time` o antes (0 si todavía no empieza ninguno). */
function segmentIndexAt(segments: readonly Segment[], time: number): number {
  let lo = 0;
  let hi = segments.length - 1;
  let found = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((segments[mid]?.start ?? Infinity) <= time) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

const isWide = () =>
  typeof window !== 'undefined' && window.matchMedia('(min-width: 1000px)').matches;

export function VideoPanel({
  ref,
  source,
  onReconnect,
  onPick,
  ideas,
  activeId,
  bestId,
  duration,
  segments,
  language,
  timingsEstimated,
  onSelectIdea,
}: Props) {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<HTMLTrackElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const previewEnd = useRef<number | null>(null);
  const [time, setTime] = useState(0);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(isWide);

  const ready = source.status === 'ready';
  const activeIdea = ideas.find((idea) => idea.id === activeId);

  useImperativeHandle(
    ref,
    () => ({
      preview(idea) {
        const video = videoRef.current;
        if (!video) return;
        const { start, end } = rangeOf(idea);
        previewEnd.current = end;
        setPreviewing(idea.title);
        video.currentTime = start;
        void video.play().catch(() => undefined);
      },
      seek(next) {
        const video = videoRef.current;
        if (!video) return;
        previewEnd.current = null;
        setPreviewing(null);
        video.currentTime = Math.max(0, next);
      },
      togglePlay() {
        const video = videoRef.current;
        if (!video) return;
        if (video.paused) void video.play().catch(() => undefined);
        else video.pause();
      },
    }),
    [],
  );

  // Subtítulos del video: una pista generada desde la transcripción (URL local, nunca sale del navegador).
  useEffect(() => {
    const track = trackRef.current;
    if (!track || !segments || segments.length === 0) return;
    const url = URL.createObjectURL(new Blob([segmentsToVtt(segments)], { type: 'text/vtt' }));
    track.src = url;
    return () => URL.revokeObjectURL(url);
  }, [segments, ready]);

  // La fila actual de la transcripción se mantiene visible dentro de su propio contenedor (sin mover la página).
  const focusTime = ready ? time : activeIdea ? rangeOf(activeIdea).start : 0;
  const currentIndex = segments ? segmentIndexAt(segments, focusTime) : 0;
  useEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>('[aria-current="true"]');
    const scroller = list?.parentElement;
    if (scroller && row)
      scroller.scrollTop = Math.max(0, row.offsetTop - scroller.clientHeight / 3);
  }, [currentIndex, transcriptOpen]);

  function handleTimeUpdate() {
    const video = videoRef.current;
    if (!video) return;
    setTime(video.currentTime);
    const end = previewEnd.current;
    if (end !== null && video.currentTime >= end) {
      video.pause();
      previewEnd.current = null;
      setPreviewing(null);
    }
  }

  function seekFromTranscript(start: number) {
    const video = videoRef.current;
    if (!video) return;
    previewEnd.current = null;
    setPreviewing(null);
    video.currentTime = start;
  }

  const percent = (seconds: number) =>
    duration > 0 ? `${Math.min(100, Math.max(0, (seconds / duration) * 100))}%` : '0%';

  return (
    <div className={styles.panel}>
      <h2 className={styles.panelTitle}>{t('video.label')}</h2>

      {source.status === 'loading' ? <p role="status">{t('video.loading')}</p> : null}

      {source.status === 'needsPermission' ? (
        <div className={styles.videoNotice}>
          <p>{t('video.needsPermission')}</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={onReconnect}>
            {t('video.reconnect')}
          </button>
        </div>
      ) : null}

      {source.status === 'denied' ||
      source.status === 'missing' ||
      source.status === 'unsupported' ? (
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
      ) : null}

      {source.status === 'none' ? <p className="muted">{t('video.none')}</p> : null}

      {source.status === 'ready' ? (
        <>
          <video
            ref={videoRef}
            className={styles.video}
            src={source.url}
            controls
            playsInline
            preload="metadata"
            onTimeUpdate={handleTimeUpdate}
            onSeeked={handleTimeUpdate}
            onError={() => setFailed(true)}
            onLoadedData={() => setFailed(false)}
          >
            <track
              ref={trackRef}
              kind="captions"
              srcLang={language === 'auto' ? undefined : language}
              label={t('video.transcript.title')}
              default
            />
          </video>
          {failed ? (
            <p role="alert" className={styles.videoError}>
              {t('video.error')}
            </p>
          ) : null}
          <p className="field-hint">{t('video.private')}</p>
        </>
      ) : null}

      {previewing ? (
        <p role="status" className={styles.previewing}>
          {t('video.previewing', { title: previewing })}
        </p>
      ) : null}

      {duration > 0 && ideas.length > 0 ? (
        <div className={styles.markers} role="group" aria-label={t('video.markers')}>
          {ideas
            .filter((idea) => !isDiscarded(idea) || idea.id === activeId)
            .map((idea) => {
              const { start, end } = rangeOf(idea);
              return (
                <button
                  key={idea.id}
                  type="button"
                  className={styles.marker}
                  style={{
                    left: percent(start),
                    width: `max(10px, calc(${percent(end)} - ${percent(start)}))`,
                  }}
                  data-active={idea.id === activeId ? 'true' : undefined}
                  data-best={idea.id === bestId ? 'true' : undefined}
                  aria-current={idea.id === activeId ? 'true' : undefined}
                  aria-label={`${idea.title}, ${formatTimecode(start)}`}
                  onClick={() => onSelectIdea(idea.id)}
                />
              );
            })}
          {ready ? (
            <span className={styles.playhead} style={{ left: percent(time) }} aria-hidden="true" />
          ) : null}
        </div>
      ) : null}

      <details
        className={styles.transcript}
        open={transcriptOpen}
        onToggle={(event) => setTranscriptOpen(event.currentTarget.open)}
      >
        <summary>{t('video.transcript.title')}</summary>
        {segments && segments.length > 0 ? (
          <>
            {timingsEstimated ? (
              <p className="field-hint">{t('video.transcript.estimated')}</p>
            ) : null}
            {/* Una región con scroll tiene que poder enfocarse para desplazarla con el teclado (axe:
                scrollable-region-focusable). Cuando hay video sus filas son botones, pero sin video no. */}
            <div
              className={styles.transcriptScroll}
              role="region"
              aria-label={t('video.transcript.title')}
              // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
              tabIndex={0}
            >
              <ol ref={listRef} className={styles.segments}>
                {segments
                  .slice(Math.max(0, currentIndex - ROWS_BEFORE), currentIndex + ROWS_AFTER)
                  .map((segment) => {
                    const current = segment === segments[currentIndex];
                    const inIdea =
                      activeIdea !== undefined &&
                      segment.end > rangeOf(activeIdea).start &&
                      segment.start < rangeOf(activeIdea).end;
                    const content = (
                      <>
                        <span className="mono">{formatTimecode(segment.start)}</span>
                        <span>{segment.text}</span>
                      </>
                    );
                    return (
                      <li
                        key={segment.id}
                        className={styles.segment}
                        data-in-idea={inIdea ? 'true' : undefined}
                        aria-current={current ? 'true' : undefined}
                      >
                        {ready ? (
                          <button
                            type="button"
                            className={styles.segmentButton}
                            onClick={() => seekFromTranscript(segment.start)}
                          >
                            {content}
                          </button>
                        ) : (
                          <div className={styles.segmentButton}>{content}</div>
                        )}
                      </li>
                    );
                  })}
              </ol>
            </div>
          </>
        ) : (
          <p className="muted">{t('video.transcript.empty')}</p>
        )}
      </details>

      {!activeIdea && ideas.length > 0 ? <p className="field-hint">{t('video.noIdea')}</p> : null}
    </div>
  );
}
