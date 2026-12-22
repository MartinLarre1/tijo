import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react';
import { Link, useParams } from 'react-router';
import { clipRange } from '@/core/clip';
import { buildBundle, zipFiles, type ExportFile } from '@/core/export/bundle';
import { fileNameFor, planExport } from '@/core/export/plan';
import {
  chosenFrameRate,
  DEFAULT_EXPORT_SETTINGS,
  exportQueue,
  moveItem,
  queueDuration,
} from '@/core/export/queue';
import { formatDuration, formatTimecode, slugify, stripExtension } from '@/core/format';
import { buildProjectFile } from '@/core/project-file';
import { flattenWords } from '@/core/sentences';
import {
  EXPORT_FORMATS,
  FRAME_RATES,
  OUTPUT_WIDTHS,
  type ExportFormat,
  type ExportSettings,
  type FrameRate,
  type Idea,
  type Project,
  type StoredTranscript,
} from '@/core/types';
import { useLocale, useT } from '@/i18n/use-t';
import { getLimits } from '@/plans/limits';
import {
  getProject,
  getStoredTranscript,
  listIdeas,
  setExportOrder,
  updateIdea,
  updateProject,
} from '@/storage/db';
import { ClipRender } from '@/ui/components/ClipRender';
import { DownloadIcon, TrashIcon } from '@/ui/components/icons';
import { downloadBlob } from '@/ui/lib/download';
import { useAsync } from '@/ui/lib/use-async';
import { usePageTitle } from '@/ui/lib/use-page-title';
import styles from './Export.module.css';

type Loaded = { project: Project; transcript: StoredTranscript | null; ideas: Idea[] };
type Message = { kind: 'ok' | 'error'; text: string };

const GUIDES = ['premiere', 'resolve', 'finalcut', 'capcut'] as const;
const HANDLE_STEPS = [0, 0.5, 1, 2, 3, 5] as const;

/** La pantalla de exportación de un proyecto: carga los datos y deja que `Exporter` haga el resto. */
export function Component() {
  const t = useT();
  const { id = '' } = useParams();
  usePageTitle('pages.export');

  const load = useCallback(async (): Promise<Loaded | null> => {
    const [project, transcript, ideas] = await Promise.all([
      getProject(id),
      getStoredTranscript(id),
      listIdeas(id),
    ]);
    return project ? { project, transcript: transcript ?? null, ideas } : null;
  }, [id]);
  const { data, error, loading } = useAsync(load);

  if (error) {
    return (
      <p className={`${styles.status} ${styles.statusError}`} role="alert">
        {t('common.loadError')}
      </p>
    );
  }
  if (data === undefined || loading) return <p role="status">{t('common.loading')}</p>;
  if (data === null) {
    return (
      <div className={styles.screen}>
        <h1 className={styles.title}>{t('projectView.notFoundTitle')}</h1>
        <p className="lead">{t('projectView.notFoundText')}</p>
        <div>
          <Link className="btn btn-primary" to="/app">
            {t('projectView.back')}
          </Link>
        </div>
      </div>
    );
  }
  return <Exporter key={data.project.id} {...data} />;
}

function Exporter({ project: initialProject, transcript, ideas: initialIdeas }: Loaded) {
  const t = useT();
  const locale = useLocale();
  const [project, setProject] = useState(initialProject);
  const [queue, setQueue] = useState(() => exportQueue(initialIdeas));
  const [settings, setSettings] = useState<ExportSettings>(() => ({
    ...DEFAULT_EXPORT_SETTINGS,
    ...initialProject.exportSettings,
  }));
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  /** Mientras se crean clips no se cambia lo que los define (tamaño, cuadros por segundo). */
  const [rendering, setRendering] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const words = useMemo(
    () => (transcript?.parsed ? flattenWords(transcript.parsed) : []),
    [transcript],
  );
  const { fps, detected } = chosenFrameRate({ source: project.source, exportSettings: settings });
  const transcriptOnly = project.source.kind === 'transcript';
  // Sin video no hay nombre de archivo de medio: el del .srt confundiría al editor; va su nombre sin extensión.
  const mediaName = transcriptOnly
    ? stripExtension(project.source.fileName)
    : project.source.fileName;
  const measured = project.source.fps;
  const duration = useMemo(
    () =>
      Math.max(
        project.source.duration,
        words[words.length - 1]?.end ?? 0,
        ...queue.map((idea) => clipRange(idea).end),
      ),
    [project.source.duration, words, queue],
  );

  const saveSettings = (patch: Partial<ExportSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    updateProject(project.id, { exportSettings: next }).then(setProject, () =>
      setMessage({ kind: 'error', text: t('exportPage.saveError') }),
    );
  };

  const reorder = (from: number, to: number) => {
    if (to < 0 || to >= queue.length || from === to) return;
    const previous = queue;
    const next = moveItem(queue, from, to);
    setQueue(next);
    const moved = next[to];
    if (moved) {
      setMessage({ kind: 'ok', text: t('exportPage.moved', { title: moved.title, n: to + 1 }) });
    }
    setExportOrder(
      project.id,
      next.map((idea) => idea.id),
    ).catch(() => {
      setQueue(previous);
      setMessage({ kind: 'error', text: t('exportPage.orderError') });
    });
  };

  const removeFromQueue = (idea: Idea) => {
    setQueue((list) => list.filter((item) => item.id !== idea.id));
    updateIdea(idea.id, { status: 'new' }).catch(() => {
      setQueue((list) => exportQueue([...list, idea]));
      setMessage({ kind: 'error', text: t('exportPage.saveError') });
    });
  };

  const formats = useMemo(() => {
    const chosen = new Set<ExportFormat>(settings.formats);
    if (words.length === 0) {
      chosen.delete('srt');
      chosen.delete('vtt');
    }
    return chosen;
  }, [settings.formats, words.length]);

  const baseName = slugify(project.name);
  const files: ExportFile[] = useMemo(() => {
    if (!fps || queue.length === 0) return [];
    const plan = planExport({
      projectName: project.name,
      source: project.source,
      duration,
      ideas: queue,
      settings: { ...settings, fps },
    });
    const ordered = new Map(queue.map((idea, index) => [idea.id, index]));
    return buildBundle({
      plan,
      formats,
      source: { ...project.source, fileName: mediaName, duration },
      words,
      projectJson: formats.has('json')
        ? buildProjectFile({
            project,
            transcript,
            ideas: initialIdeas.map((idea) => {
              const index = ordered.get(idea.id);
              return index === undefined
                ? { ...idea, status: idea.status === 'selected' ? 'new' : idea.status }
                : { ...idea, exportOrder: index };
            }),
            exportedAt: new Date().toISOString(),
          })
        : undefined,
      csvHeaders: {
        n: t('exportPage.csv.n'),
        title: t('exportPage.csv.title'),
        start: t('exportPage.csv.start'),
        end: t('exportPage.csv.end'),
        duration: t('exportPage.csv.duration'),
        score: t('exportPage.csv.score'),
        file: t('exportPage.csv.file'),
        hook: t('exportPage.csv.hook'),
      },
      readme: t('exportPage.readme', {
        date: new Date().toLocaleDateString(locale),
        file: mediaName,
        fps,
        handles: settings.handles,
      }),
      baseName,
    });
  }, [
    mediaName,
    fps,
    queue,
    project,
    duration,
    settings,
    formats,
    words,
    transcript,
    initialIdeas,
    t,
    locale,
    baseName,
  ]);

  const markDone = () => {
    if (project.stage === 'done') return;
    updateProject(project.id, { stage: 'done' }).then(setProject, () => undefined);
  };

  const downloadZip = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const bytes = await zipFiles(files);
      const name = `${baseName}_tijo.zip`;
      downloadBlob(new Blob([bytes as BlobPart], { type: 'application/zip' }), name);
      setMessage({ kind: 'ok', text: t('exportPage.done', { name }) });
      markDone();
    } catch (failure) {
      const details = failure instanceof Error ? failure.message : String(failure);
      setMessage({ kind: 'error', text: t('exportPage.failed', { details }) });
    } finally {
      setBusy(false);
    }
  };

  const downloadOne = (file: ExportFile) => {
    downloadBlob(new Blob([file.content], { type: file.mime }), file.name);
    setMessage({ kind: 'ok', text: t('exportPage.done', { name: file.name }) });
    markDone();
  };

  const onDragStart = (index: number) => (event: DragEvent<HTMLLIElement>) => {
    setDragging(index);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(index));
  };
  const onDragOver = (index: number) => (event: DragEvent<HTMLLIElement>) => {
    event.preventDefault();
    setOver(index);
  };
  const onDrop = (index: number) => (event: DragEvent<HTMLLIElement>) => {
    event.preventDefault();
    if (dragging !== null) reorder(dragging, index);
    setDragging(null);
    setOver(null);
  };

  useEffect(() => {
    if (!message || message.kind === 'error') return;
    const timer = window.setTimeout(() => setMessage(null), 6000);
    return () => window.clearTimeout(timer);
  }, [message]);

  const total = queueDuration(queue);
  const example = fileNameFor(settings.template, {
    project: project.name,
    n: 1,
    title: queue[0]?.title ?? 'clip',
  });

  return (
    <div className={styles.screen}>
      <div className={styles.head}>
        <div>
          <Link className="btn btn-secondary btn-sm" to={`/app/p/${project.id}`}>
            {t('exportPage.back')}
          </Link>
        </div>
        <h1 className={styles.title}>{t('exportPage.title')}</h1>
        <p className="muted">
          {project.name} · <span className="mono">{project.source.fileName}</span>
        </p>
        <p className="lead">{t('exportPage.lead')}</p>
      </div>

      {message ? (
        <p
          className={`${styles.status} ${message.kind === 'error' ? styles.statusError : ''}`}
          role={message.kind === 'error' ? 'alert' : 'status'}
        >
          {message.text}
        </p>
      ) : null}

      {queue.length === 0 ? (
        <section className={`card ${styles.section}`} aria-labelledby="export-empty">
          <h2 id="export-empty" className={styles.sectionTitle}>
            {t('exportPage.emptyTitle')}
          </h2>
          <p className="muted">{t('exportPage.emptyText')}</p>
          <div>
            <Link className="btn btn-primary" to={`/app/p/${project.id}`}>
              {t('exportPage.emptyCta')}
            </Link>
          </div>
        </section>
      ) : (
        <div className={styles.layout}>
          <div className={styles.column}>
            <section className={styles.section} aria-labelledby="export-queue">
              <h2 id="export-queue" className={styles.sectionTitle}>
                {t('exportPage.queueTitle')}
              </h2>
              <p className="muted">
                {queue.length === 1
                  ? t('exportPage.queueSummaryOne', { duration: formatDuration(total) })
                  : t('exportPage.queueSummaryMany', {
                      n: queue.length,
                      duration: formatDuration(total),
                    })}{' '}
                · {t('exportPage.queueHelp')}
              </p>
              <ol className={styles.queue}>
                {queue.map((idea, index) => {
                  const range = clipRange(idea);
                  const classes = [
                    styles.item,
                    dragging === index ? styles.itemDragging : '',
                    over === index && dragging !== index ? styles.itemOver : '',
                  ].join(' ');
                  return (
                    <li
                      key={idea.id}
                      className={classes}
                      draggable
                      onDragStart={onDragStart(index)}
                      onDragOver={onDragOver(index)}
                      onDragLeave={() => setOver(null)}
                      onDrop={onDrop(index)}
                      onDragEnd={() => {
                        setDragging(null);
                        setOver(null);
                      }}
                    >
                      <span className={styles.itemNumber} aria-hidden="true">
                        {index + 1}
                      </span>
                      <span className={styles.itemText}>
                        <span className={styles.itemTitle}>{idea.title}</span>
                        <span className={styles.itemMeta}>
                          {formatTimecode(range.start)} – {formatTimecode(range.end)} ·{' '}
                          {formatDuration(range.end - range.start)}
                        </span>
                      </span>
                      <span className={styles.itemActions}>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={t('exportPage.moveUp', { title: idea.title })}
                          disabled={index === 0}
                          onClick={() => reorder(index, index - 1)}
                        >
                          <span aria-hidden="true">↑</span>
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={t('exportPage.moveDown', { title: idea.title })}
                          disabled={index === queue.length - 1}
                          onClick={() => reorder(index, index + 1)}
                        >
                          <span aria-hidden="true">↓</span>
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={t('exportPage.remove', { title: idea.title })}
                          onClick={() => removeFromQueue(idea)}
                        >
                          <TrashIcon size={16} />
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>

            <section className={styles.section} aria-labelledby="export-settings">
              <h2 id="export-settings" className={styles.sectionTitle}>
                {t('exportPage.settingsTitle')}
              </h2>
              {transcriptOnly ? (
                <p className="notice">
                  <span className="notice-body">{t('exportPage.transcriptOnly')}</span>
                </p>
              ) : null}
              <div className={styles.fieldGroup}>
                <label className="field-label" htmlFor="export-fps">
                  {t('exportPage.fps')}
                </label>
                <select
                  id="export-fps"
                  className="field"
                  value={fps ?? ''}
                  disabled={rendering}
                  aria-describedby={detected ? undefined : 'export-fps-hint'}
                  onChange={(event) =>
                    saveSettings({ fps: Number(event.target.value) as FrameRate })
                  }
                >
                  {fps === null ? <option value="">{t('exportPage.fpsChoose')}</option> : null}
                  {FRAME_RATES.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate === detected ? t('exportPage.fpsDetected', { fps: rate }) : rate}
                    </option>
                  ))}
                </select>
                {detected ? null : (
                  <p id="export-fps-hint" className="field-hint">
                    {measured
                      ? t('exportPage.fpsVariable', { fps: Math.round(measured * 100) / 100 })
                      : t('exportPage.fpsMissing')}
                  </p>
                )}
              </div>

              <div className={styles.fieldGroup}>
                <label className="field-label" htmlFor="export-width">
                  {t('exportPage.resolution')}
                </label>
                <select
                  id="export-width"
                  className="field"
                  value={settings.width}
                  disabled={rendering}
                  onChange={(event) =>
                    saveSettings({ width: Number(event.target.value) as ExportSettings['width'] })
                  }
                >
                  {OUTPUT_WIDTHS.map((width) => (
                    <option key={width} value={width}>
                      {t('exportPage.resolutionValue', {
                        width,
                        height: width,
                        width2: (width * 16) / 9,
                      })}
                    </option>
                  ))}
                </select>
              </div>

              <fieldset className={styles.options}>
                <legend>{t('exportPage.sequence')}</legend>
                {(['single', 'perClip'] as const).map((mode) => (
                  <label key={mode} className={styles.option}>
                    <input
                      type="radio"
                      name="export-sequence"
                      checked={settings.sequenceMode === mode}
                      onChange={() => saveSettings({ sequenceMode: mode })}
                    />
                    <span>
                      {mode === 'single'
                        ? t('exportPage.sequenceSingle')
                        : t('exportPage.sequencePerClip')}
                    </span>
                  </label>
                ))}
              </fieldset>

              <div className={styles.fieldGroup}>
                <label className="field-label" htmlFor="export-template">
                  {t('exportPage.template')}
                </label>
                <input
                  id="export-template"
                  className="field mono"
                  value={settings.template}
                  maxLength={200}
                  spellCheck={false}
                  aria-describedby="export-template-hint"
                  onChange={(event) => saveSettings({ template: event.target.value })}
                />
                <p id="export-template-hint" className="field-hint">
                  {t('exportPage.templateHelp', { example })}
                </p>
              </div>

              <div className={styles.fieldGroup}>
                <label className="field-label" htmlFor="export-handles">
                  {t('exportPage.handles')}
                </label>
                <select
                  id="export-handles"
                  className="field"
                  value={settings.handles}
                  aria-describedby="export-handles-hint"
                  onChange={(event) => saveSettings({ handles: Number(event.target.value) })}
                >
                  {HANDLE_STEPS.map((step) => (
                    <option key={step} value={step}>
                      {t('exportPage.seconds', { n: step.toLocaleString(locale) })}
                    </option>
                  ))}
                </select>
                <p id="export-handles-hint" className="field-hint">
                  {t('exportPage.handlesHelp')}
                </p>
              </div>
            </section>
          </div>

          <div className={styles.column}>
            <section className={styles.section} aria-labelledby="export-formats">
              <h2 id="export-formats" className={styles.sectionTitle}>
                {t('exportPage.formatsTitle')}
              </h2>
              <fieldset className={styles.options}>
                <legend className="sr-only">{t('exportPage.formatsTitle')}</legend>
                {EXPORT_FORMATS.map((format) => {
                  const disabled = (format === 'srt' || format === 'vtt') && words.length === 0;
                  return (
                    <label
                      key={format}
                      className={`${styles.option} ${disabled ? styles.optionDisabled : ''}`}
                    >
                      <input
                        type="checkbox"
                        disabled={disabled}
                        checked={formats.has(format)}
                        onChange={(event) => {
                          const others = settings.formats.filter((f) => f !== format);
                          saveSettings({
                            formats: event.target.checked ? [...others, format] : others,
                          });
                        }}
                      />
                      <span>{t(`exportPage.format.${format}`)}</span>
                    </label>
                  );
                })}
                {/* FCPXML (opcional, experimental) queda sin hacer: ver PROGRESS.md. */}
                <label className={`${styles.option} ${styles.optionDisabled}`}>
                  <input type="checkbox" disabled checked={false} readOnly />
                  <span>
                    {t('exportPage.fcpxml')}
                    <span className={`chip ${styles.soon}`}>{t('exportPage.soon')}</span>
                  </span>
                </label>
              </fieldset>
              {formats.has('fcp7xml') ? (
                <p className="field-hint">{t('exportPage.xmlNote')}</p>
              ) : null}
              {words.length === 0 ? (
                <p className="field-hint">{t('exportPage.noSubtitles')}</p>
              ) : null}
            </section>

            <section className={styles.section} aria-labelledby="export-files">
              <h2 id="export-files" className={styles.sectionTitle}>
                {t('exportPage.filesTitle')}
              </h2>
              {!fps ? (
                <p className="field-hint">{t('exportPage.fpsMissing')}</p>
              ) : files.length === 0 ? (
                <p className="field-hint">{t('exportPage.filesNone')}</p>
              ) : (
                <>
                  <ul className={styles.files}>
                    {files.map((file) => (
                      <li key={file.path} className={styles.file}>
                        <span className={styles.fileName}>{file.path}</span>
                        <button
                          type="button"
                          className={`btn btn-secondary btn-sm ${styles.fileButton}`}
                          aria-label={`${t('exportPage.downloadOne')} ${file.name}`}
                          onClick={() => downloadOne(file)}
                        >
                          <DownloadIcon size={16} /> {t('exportPage.downloadOne')}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() => void downloadZip()}
                    >
                      <DownloadIcon size={18} />{' '}
                      {busy ? t('exportPage.zipping') : t('exportPage.downloadZip')}
                    </button>
                  </div>
                </>
              )}
            </section>

            {getLimits().renderClips ? (
              <ClipRender
                project={project}
                queue={queue}
                words={words}
                settings={settings}
                fps={fps}
                duration={duration}
                onSettings={saveSettings}
                onRendering={setRendering}
                onDownloaded={markDone}
              />
            ) : null}

            <section className={styles.section} aria-labelledby="export-guide">
              <h2 id="export-guide" className={styles.sectionTitle}>
                {t('exportPage.guideTitle')}
              </h2>
              <p>
                {transcriptOnly
                  ? t('exportPage.relinkNoteTranscript', { file: mediaName })
                  : t('exportPage.relinkNote', { file: mediaName })}
              </p>
              <div className={styles.guide}>
                {GUIDES.map((guide) => (
                  <div key={guide} className={`card ${styles.guideItem}`}>
                    <h3 className={styles.guideName}>{t(`exportPage.guide.${guide}.name`)}</h3>
                    <p className="muted">{t(`exportPage.guide.${guide}.steps`)}</p>
                  </div>
                ))}
              </div>
              <p className="muted">{t('exportPage.timecodeNote')}</p>
              <h3 className={styles.guideName}>{t('exportPage.limitsTitle')}</h3>
              <p className="muted">{t('exportPage.limits')}</p>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
