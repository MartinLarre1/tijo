import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useBlocker } from 'react-router';
import { planExport, type PlannedClip } from '@/core/export/plan';
import { formatBytes, formatDuration, slugify } from '@/core/format';
import { unsupportedCharacters } from '@/core/render/ass';
import type { FlatWord } from '@/core/sentences';
import { RENDER_MODES, type ExportSettings, type FrameRate, type Idea } from '@/core/types';
import type { Project } from '@/core/types';
import { useT } from '@/i18n/use-t';
import { clipCaptions, clipLength, createClips, type BatchProgress } from '@/render/create-clips';
import { engineBytes, preferredEngine } from '@/render/engine';
import { DownloadIcon } from '@/ui/components/icons';
import { downloadBlob } from '@/ui/lib/download';
import { readMediaMetadata } from '@/ui/lib/media-metadata';
import { copyText } from '@/ui/lib/report-error';
import { useVideoSource } from '@/ui/lib/use-video-source';
import { zipBlobs } from '@/ui/lib/zip-blobs';
import { ConfirmDialog } from './Dialog';
import { VideoSourceNotice } from './VideoSourceNotice';
import styles from './ClipRender.module.css';

const DEFAULT_RENDER = { mode: 'precise', captions: true } as const;

/** fflate no escribe ZIP de más de 4 GB: por encima de esto, los clips se bajan de a uno. */
const MAX_ZIP_BYTES = 3.5 * 1024 ** 3;

type Job =
  | { status: 'waiting' }
  | { status: 'working'; fraction: number }
  | { status: 'done'; blob: Blob; took: number; downloaded: boolean }
  | { status: 'error'; details: string };

type Props = {
  project: Project;
  queue: readonly Idea[];
  words: readonly FlatWord[];
  settings: ExportSettings;
  fps: FrameRate | null;
  duration: number;
  onSettings: (patch: Partial<ExportSettings>) => void;
  onRendering: (rendering: boolean) => void;
  onDownloaded: () => void;
};

/** Crear los MP4 de la cola, uno por vez, en este navegador. Los resultados viven solo mientras la pantalla está abierta. */
export function ClipRender({
  project,
  queue,
  words,
  settings,
  fps,
  duration,
  onSettings,
  onRendering,
  onDownloaded,
}: Props) {
  const t = useT();
  const ids = useId();
  const { source, reconnect, pickFile } = useVideoSource(project);
  const render = settings.render ?? DEFAULT_RENDER;
  const captions = render.mode === 'precise' && render.captions && words.length > 0;

  // Un clip hecho solo vale para lo que se pidió: si cambia algo que lo define, hay que crearlo otra vez.
  const signature = (idea: Idea) => [render.mode, captions, settings.width, fps, idea.id].join('|');
  const [jobs, setJobs] = useState<ReadonlyMap<string, Job>>(new Map());
  const setJob = (key: string, job: Job) => setJobs((map) => new Map(map).set(key, job));

  const [running, setRunning] = useState<AbortController | null>(null);
  const [download, setDownload] = useState<{ loaded: number; total: number } | null>(null);
  const [batch, setBatch] = useState<BatchProgress | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [zipping, setZipping] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  // Los nombres salen del mismo plan que el resto de la exportación. Sin márgenes: un clip terminado no los lleva.
  const clips = useMemo(
    () =>
      planExport({
        projectName: project.name,
        source: project.source,
        duration,
        ideas: queue,
        settings: { ...settings, fps: fps ?? 30, handles: 0 },
      }).clips,
    [project.name, project.source, duration, queue, settings, fps],
  );
  const jobOf = (clip: PlannedClip) => jobs.get(signature(clip.idea));
  const finished = clips.flatMap((clip) => {
    const job = jobOf(clip);
    return job?.status === 'done' ? [{ clip, job }] : [];
  });
  const pending = clips.filter((clip) => jobOf(clip)?.status !== 'done');

  const missing = useMemo(() => {
    if (render.mode === 'fast') return [];
    const text = clips
      .flatMap((clip) => [
        clip.edits.hookText ?? '',
        ...clipCaptions(clip, captions ? words : []).map((block) => block.text),
      ])
      .join(' ');
    return unsupportedCharacters(text);
  }, [clips, words, captions, render.mode]);

  // ---------- Salir ----------
  const wouldLose = running !== null || finished.some(({ job }) => !job.downloaded);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      wouldLose && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!wouldLose) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [wouldLose]);

  // ---------- Crear ----------
  async function start(targets: readonly PlannedClip[]) {
    if (source.status !== 'ready' || !fps || active.current || targets.length === 0) return;
    const controller = new AbortController();
    active.current = controller;
    setRunning(controller);
    onRendering(true);
    setMessage(null);
    setBatch({ fraction: 0, remaining: null });
    // Suelta lo que ya no corresponde a la cola ni a los ajustes de ahora, para devolver esa memoria.
    const valid = new Set(clips.map((clip) => signature(clip.idea)));
    setJobs((map) => {
      const next = new Map([...map].filter(([key]) => valid.has(key)));
      for (const clip of targets) next.set(signature(clip.idea), { status: 'waiting' });
      return next;
    });
    try {
      let { width, height } = project.source;
      if (!width || !height) ({ width, height } = await readMediaMetadata(source.file, 'video'));
      if (!width || !height) throw new Error(t('exportPage.render.noPicture'));
      await createClips(
        targets,
        {
          file: source.file,
          picture: { width, height },
          fps,
          width: settings.width,
          mode: render.mode,
          words: captions ? words : [],
        },
        {
          signal: controller.signal,
          onDownload: (loaded, total) => setDownload(loaded < total ? { loaded, total } : null),
          onProgress: (clip, fraction, progress) => {
            setJob(signature(clip.idea), { status: 'working', fraction });
            setBatch(progress);
          },
          onResult: (clip, result) =>
            setJob(
              signature(clip.idea),
              result.status === 'done' ? { ...result, downloaded: false } : result,
            ),
        },
      );
    } catch (error) {
      // Cancelado (o el video no se pudo leer): lo terminado se queda; lo demás vuelve a estar sin crear.
      setJobs(
        (map) =>
          new Map([...map].filter(([, job]) => job.status === 'done' || job.status === 'error')),
      );
      const details = error instanceof Error ? error.message : String(error);
      setMessage(
        controller.signal.aborted
          ? { kind: 'ok', text: t('exportPage.render.cancelled') }
          : { kind: 'error', text: t('exportPage.failed', { details }) },
      );
    } finally {
      active.current = null;
      setRunning(null);
      setBatch(null);
      setDownload(null);
      onRendering(false);
    }
  }

  // ---------- Descargar ----------
  const markDownloaded = (keys: readonly string[]) => {
    setJobs((map) => {
      const next = new Map(map);
      for (const key of keys) {
        const job = next.get(key);
        if (job?.status === 'done') next.set(key, { ...job, downloaded: true });
      }
      return next;
    });
    onDownloaded();
  };
  const downloadOne = (clip: PlannedClip, blob: Blob) => {
    downloadBlob(blob, `${clip.name}.mp4`);
    markDownloaded([signature(clip.idea)]);
  };
  const zipBytes = finished.reduce((sum, { job }) => sum + job.blob.size, 0);
  const downloadAll = async () => {
    setZipping(true);
    try {
      const zip = await zipBlobs(
        finished.map(({ clip, job }) => ({ name: `${clip.name}.mp4`, blob: job.blob })),
      );
      downloadBlob(zip, `${slugify(project.name)}_clips.zip`);
      markDownloaded(finished.map(({ clip }) => signature(clip.idea)));
    } catch (error) {
      const details = error instanceof Error ? error.message : String(error);
      setMessage({ kind: 'error', text: t('exportPage.failed', { details }) });
    } finally {
      setZipping(false);
    }
  };

  const heading = (
    <h2 id={`${ids}-title`} className={styles.title}>
      {t('exportPage.render.title')}
    </h2>
  );
  if (project.source.kind !== 'video') {
    return (
      <section className={styles.section} aria-labelledby={`${ids}-title`}>
        {heading}
        <p className="muted">
          {t(
            project.source.kind === 'audio'
              ? 'exportPage.render.audioOnly'
              : 'exportPage.render.transcriptOnly',
          )}
        </p>
      </section>
    );
  }

  const ready = source.status === 'ready' && fps !== null;
  const setRender = (patch: Partial<typeof render>) =>
    onSettings({ render: { mode: render.mode, captions: render.captions, ...patch } });

  return (
    <section className={styles.section} aria-labelledby={`${ids}-title`}>
      {heading}
      <p className="muted">{t('exportPage.render.lead')}</p>

      <fieldset className={styles.options} disabled={running !== null}>
        <legend className="sr-only">{t('exportPage.render.modeLabel')}</legend>
        {RENDER_MODES.map((mode) => (
          <label key={mode} className={styles.option}>
            <input
              type="radio"
              name={`${ids}-mode`}
              checked={render.mode === mode}
              onChange={() => setRender({ mode })}
            />
            <span>
              {t(`exportPage.render.mode.${mode}.name`)}
              <span className={styles.hint}>{t(`exportPage.render.mode.${mode}.help`)}</span>
            </span>
          </label>
        ))}
        {render.mode === 'precise' ? (
          <label className={styles.option}>
            <input
              type="checkbox"
              disabled={words.length === 0}
              checked={captions}
              onChange={(event) => setRender({ captions: event.target.checked })}
            />
            <span>{t('exportPage.render.captions')}</span>
          </label>
        ) : null}
      </fieldset>

      {missing.length > 0 ? (
        <p className="notice">
          <span className="notice-body">
            {t('exportPage.render.missingCharacters', { list: missing.slice(0, 12).join(' ') })}
          </span>
        </p>
      ) : null}
      <p className="field-hint">
        {t(
          preferredEngine() === 'multi' ? 'exportPage.render.slow' : 'exportPage.render.slowSingle',
        )}{' '}
        {t('exportPage.render.firstDownload', { size: formatBytes(engineBytes()) })}{' '}
        <a href="/licenses/ffmpeg.txt" target="_blank" rel="noreferrer">
          {t('exportPage.render.license')}
        </a>
      </p>
      <VideoSourceNotice
        source={source}
        noneText=""
        onReconnect={() => void reconnect()}
        onPick={pickFile}
      />
      {fps === null ? <p className="field-hint">{t('exportPage.fpsMissing')}</p> : null}

      {message ? (
        <p
          className={message.kind === 'error' ? styles.error : styles.ok}
          role={message.kind === 'error' ? 'alert' : 'status'}
        >
          {message.text}
        </p>
      ) : null}

      <ul className={styles.clips}>
        {clips.map((clip) => {
          const job = jobOf(clip);
          const { title } = clip.idea;
          return (
            <li key={clip.idea.id} className={styles.clip}>
              <div className={styles.clipRow}>
                <span className={styles.clipText}>
                  <span className={styles.clipTitle}>{title}</span>
                  <span className={styles.clipMeta}>
                    {formatDuration(clipLength(clip))}
                    {job?.status === 'waiting' ? ` · ${t('exportPage.render.waiting')}` : null}
                    {job?.status === 'working' ? ` · ${Math.floor(job.fraction * 100)} %` : null}
                    {job?.status === 'done'
                      ? ` · ${t('exportPage.render.ready', {
                          size: formatBytes(job.blob.size),
                          time: formatDuration(Math.max(1, job.took)),
                        })}`
                      : null}
                  </span>
                </span>
                {job?.status === 'done' ? (
                  <button
                    type="button"
                    className={`btn btn-secondary btn-sm ${styles.button}`}
                    aria-label={`${t('exportPage.downloadOne')} ${clip.name}.mp4`}
                    onClick={() => downloadOne(clip, job.blob)}
                  >
                    <DownloadIcon size={16} /> {t('exportPage.downloadOne')}
                  </button>
                ) : running ? null : (
                  <button
                    type="button"
                    className={`btn btn-secondary btn-sm ${styles.button}`}
                    aria-label={t('exportPage.render.createOneLabel', { title })}
                    disabled={!ready}
                    onClick={() => void start([clip])}
                  >
                    {t(
                      job?.status === 'error'
                        ? 'exportPage.render.retry'
                        : 'exportPage.render.createOne',
                    )}
                  </button>
                )}
              </div>
              {job?.status === 'error' ? (
                <div className={styles.error} role="alert">
                  <p>{t('exportPage.render.clipError')}</p>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void copyText(job.details)}
                  >
                    {t('exportPage.render.copyDetails')}
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {running && batch ? (
        <div className={styles.progress}>
          <label htmlFor={`${ids}-progress`}>
            {download
              ? t('exportPage.render.downloading', {
                  loaded: formatBytes(download.loaded),
                  total: formatBytes(download.total),
                })
              : t('exportPage.render.working', { percent: Math.floor(batch.fraction * 100) })}
            {!download && batch.remaining !== null
              ? ` · ${t('exportPage.render.remaining', { time: formatDuration(Math.max(1, batch.remaining)) })}`
              : null}
          </label>
          <progress
            id={`${ids}-progress`}
            max={1}
            value={download ? download.loaded / download.total : batch.fraction}
          />
          <div>
            <button type="button" className="btn btn-secondary" onClick={() => running.abort()}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <div className={styles.actions}>
          {pending.length > 0 ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!ready}
              onClick={() => void start(pending)}
            >
              {pending.length === 1
                ? t('exportPage.render.createAllOne')
                : t('exportPage.render.createAll', { n: pending.length })}
            </button>
          ) : null}
          {finished.length > 1 && zipBytes <= MAX_ZIP_BYTES ? (
            <button
              type="button"
              className={`btn ${pending.length > 0 ? 'btn-secondary' : 'btn-primary'}`}
              disabled={zipping}
              onClick={() => void downloadAll()}
            >
              <DownloadIcon size={18} />{' '}
              {zipping
                ? t('exportPage.zipping')
                : t('exportPage.render.downloadAll', { n: finished.length })}
            </button>
          ) : null}
        </div>
      )}
      {finished.length > 0 || running ? (
        <p className="field-hint">{t('exportPage.render.keepOpen')}</p>
      ) : null}

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title={t('exportPage.render.leaveTitle')}
        message={t('exportPage.render.leaveText')}
        confirmLabel={t('exportPage.render.leaveConfirm')}
        danger
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
    </section>
  );
}
