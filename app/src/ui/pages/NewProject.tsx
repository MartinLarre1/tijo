import { useCallback, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  ACCEPT_MEDIA,
  ACCEPT_TRANSCRIPT,
  classifyFile,
  detectTranscriptFormat,
} from '@/core/files';
import { formatBytes, formatDuration, stripExtension } from '@/core/format';
import { assessMedia, hasBlockingWarning, type MediaWarning } from '@/core/media-warnings';
import { clampLengths } from '@/core/settings';
import {
  IDEA_STYLES,
  TRANSCRIPTION_ENGINES,
  type IdeaStyle,
  type IdeasMode,
  type NewProjectInput,
  type ProjectSettings,
  type TranscriptionEngine,
} from '@/core/types';
import { useT, type TFunction } from '@/i18n/use-t';
import { getLimits } from '@/plans/limits';
import { aiTarget } from '@/providers/models';
import { WHISPER_MODELS, modelForEngine } from '@/providers/transcription/models';
import { LimitError, createProject, getSettings } from '@/storage/db';
import { AlertIcon } from '@/ui/components/icons';
import { DropZone } from '@/ui/components/DropZone';
import { RichText } from '@/ui/components/RichText';
import { canRememberFiles } from '@/ui/lib/file-access';
import { stashFile } from '@/ui/lib/pending-file';
import { MediaReadError, readMediaMetadata, type MediaMetadata } from '@/ui/lib/media-metadata';
import { useAsync } from '@/ui/lib/use-async';
import { usePageTitle } from '@/ui/lib/use-page-title';
import styles from './App.module.css';

// Nombres propios de idiomas: no se traducen (como "English" en el botón del encabezado).
const LANGUAGES = [
  ['es', 'Español'],
  ['en', 'English'],
  ['pt', 'Português'],
  ['fr', 'Français'],
  ['de', 'Deutsch'],
  ['it', 'Italiano'],
] as const;

type Picked = {
  file: File;
  kind: 'video' | 'audio' | 'unknown';
  handle?: FileSystemFileHandle;
  reading: boolean;
  meta?: MediaMetadata;
  readError?: 'unsupported' | 'timeout' | 'generic';
};

type Overrides = Partial<{
  name: string;
  language: string;
  engine: TranscriptionEngine;
  ideasMode: IdeasMode;
  minLen: number;
  maxLen: number;
  style: IdeaStyle;
  countAuto: boolean;
  count: number;
}>;

function warningText(warning: MediaWarning, t: TFunction): string {
  switch (warning.code) {
    case 'tooLong':
      return t('newProject.warning.tooLong', { minutes: warning.minutes, limit: warning.limit });
    case 'veryBig':
      return t('newProject.warning.veryBig', { size: formatBytes(warning.bytes) });
    case 'doubtfulFormat':
      return t('newProject.warning.doubtfulFormat', { extension: warning.extension });
    case 'unknownDuration':
      return t('newProject.warning.unknownDuration');
  }
}

export function Component() {
  const t = useT();
  const navigate = useNavigate();
  usePageTitle('pages.newProject');
  const limits = getLimits();

  const loadSettings = useCallback(() => getSettings(), []);
  const { data: settings } = useAsync(loadSettings);

  const [mode, setMode] = useState<'media' | 'transcript'>('media');
  const [picked, setPicked] = useState<Picked | null>(null);
  const [transcript, setTranscript] = useState<{ text: string; fileName?: string }>({ text: '' });
  const [overrides, setOverrides] = useState<Overrides>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const readToken = useRef(0);

  const defaultName =
    mode === 'media' && picked
      ? stripExtension(picked.file.name)
      : transcript.fileName
        ? stripExtension(transcript.fileName)
        : '';

  // Valores del formulario: lo que la persona tocó, o si no, los ajustes guardados, o el valor por defecto.
  const form = {
    name: overrides.name ?? defaultName,
    language: overrides.language ?? 'auto',
    engine: overrides.engine ?? settings?.transcriptionEngine ?? 'local-base',
    ideasMode:
      overrides.ideasMode ??
      (settings && settings.ideasProvider !== 'heuristic' ? 'ai' : 'heuristic'),
    minLen: overrides.minLen ?? settings?.defaultMinLen ?? 20,
    maxLen: overrides.maxLen ?? settings?.defaultMaxLen ?? 60,
    style: overrides.style ?? 'auto',
    countAuto: overrides.countAuto ?? true,
    count: overrides.count ?? 15,
  };
  const set = (patch: Overrides) => setOverrides((current) => ({ ...current, ...patch }));

  const warnings = useMemo(() => {
    if (mode !== 'media' || !picked || picked.reading || picked.readError) return [];
    return assessMedia({
      name: picked.file.name,
      size: picked.file.size,
      duration: picked.meta?.duration,
      maxVideoMinutes: limits.maxVideoMinutes,
    });
  }, [mode, picked, limits.maxVideoMinutes]);

  const transcriptFormat = detectTranscriptFormat(transcript.text);
  const sourceReady =
    mode === 'media'
      ? picked !== null && !picked.reading && !picked.readError && !hasBlockingWarning(warnings)
      : transcript.text.trim() !== '';
  const canSubmit = sourceReady && form.name.trim() !== '' && !submitting;

  async function handleFile(file: File, handle?: FileSystemFileHandle) {
    setError(null);
    setOverrides((current) => ({ ...current, name: undefined }));
    const kind = classifyFile(file.name, file.type);

    if (kind === 'transcript') {
      setMode('transcript');
      setPicked(null);
      setTranscript({ text: await file.text(), fileName: file.name });
      return;
    }

    setMode('media');
    if (kind === 'unknown') {
      setPicked({ file, kind, reading: false, readError: 'unsupported' });
      return;
    }
    const token = ++readToken.current;
    setPicked({ file, kind, handle, reading: true });
    try {
      const meta = await readMediaMetadata(file, kind);
      if (token === readToken.current) setPicked({ file, kind, handle, reading: false, meta });
    } catch (failure) {
      if (token !== readToken.current) return;
      const readError = failure instanceof MediaReadError ? failure.reason : 'generic';
      setPicked({ file, kind, handle, reading: false, readError });
    }
  }

  /**
   * `analyze`: con un video o audio, abre la pantalla de procesamiento y transcribe. `create`: solo crea el
   * proyecto (para quien ya tiene una transcripción en SRT o VTT y la añade dentro del proyecto).
   */
  async function submit(event: FormEvent | null, intent: 'analyze' | 'create' = 'analyze') {
    event?.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const { min, max } = clampLengths(form.minLen, form.maxLen);
      const projectSettings: ProjectSettings = {
        language: form.language,
        minLen: min,
        maxLen: max,
        style: form.style,
        mode: form.ideasMode,
        engine: form.engine,
        ideaCount: form.countAuto ? 'auto' : Math.min(200, Math.max(1, Math.round(form.count))),
      };
      let input: NewProjectInput;
      let project;
      if (mode === 'media' && picked) {
        input = {
          name: form.name,
          source: {
            kind: picked.kind === 'audio' ? 'audio' : 'video',
            fileName: picked.file.name,
            size: picked.file.size,
            duration: picked.meta?.duration ?? 0,
            width: picked.meta?.width,
            height: picked.meta?.height,
          },
          settings: projectSettings,
        };
        project = await createProject(input, { handle: picked.handle });
        if (intent === 'analyze') {
          // El archivo pasa a la pantalla de procesamiento por memoria; allí empieza solo (ver pending-file.ts).
          stashFile(project.id, picked.file);
          await navigate(`/app/p/${project.id}/procesando`, { state: { autostart: true } });
          return;
        }
      } else {
        input = {
          name: form.name,
          source: {
            kind: 'transcript',
            fileName: transcript.fileName ?? `transcript.${transcriptFormat}`,
            size: new Blob([transcript.text]).size,
            duration: 0,
          },
          settings: projectSettings,
        };
        project = await createProject(input, {
          rawTranscript: {
            text: transcript.text,
            format: transcriptFormat,
            fileName: transcript.fileName,
          },
        });
      }
      await navigate(`/app/p/${project.id}`);
    } catch (failure) {
      setError(
        failure instanceof LimitError
          ? t('projects.error.limit', { max: failure.max })
          : t('projects.error.generic', {
              details: failure instanceof Error ? failure.message : String(failure),
            }),
      );
      setSubmitting(false);
    }
  }

  const hasAiKey = settings ? aiTarget(settings) !== null : false;
  const remoteEngine = form.engine === 'groq' || form.engine === 'openai';
  const localModel = modelForEngine(form.engine);

  return (
    <div className={`${styles.stack} ${styles.narrow}`}>
      <div className={styles.headText}>
        <h1 className={styles.title}>{t('newProject.title')}</h1>
        <p className="lead">{t('newProject.intro')}</p>
        <p className="muted">{t('newProject.howItWorks')}</p>
      </div>

      {/* Sin `noValidate`: el navegador avisa con sus mensajes (accesibles) si un número queda fuera de rango. */}
      <form className={styles.form} onSubmit={(event) => void submit(event)}>
        <fieldset className={styles.group}>
          <legend>{t('newProject.source.label')}</legend>
          <div className={styles.segmented}>
            <button
              type="button"
              className={`btn ${mode === 'media' ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={mode === 'media'}
              onClick={() => setMode('media')}
            >
              {t('newProject.source.media')}
            </button>
            <button
              type="button"
              className={`btn ${mode === 'transcript' ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={mode === 'transcript'}
              onClick={() => setMode('transcript')}
            >
              {t('newProject.source.transcript')}
            </button>
          </div>
        </fieldset>

        {mode === 'media' ? (
          <>
            <DropZone
              accept={ACCEPT_MEDIA}
              title={t('newProject.drop.mediaTitle')}
              hint={t('newProject.drop.mediaHint')}
              buttonLabel={t('newProject.drop.button')}
              onFile={(file, handle) => void handleFile(file, handle)}
            />

            {picked ? (
              <section
                className={styles.stack}
                aria-label={t('newProject.summary.title')}
                aria-live="polite"
              >
                {picked.reading ? <p role="status">{t('newProject.reading')}</p> : null}
                {picked.readError ? (
                  <p className={`${styles.warning} ${styles.warningError}`} role="alert">
                    <AlertIcon size={20} />
                    <span>{t(`newProject.readError.${picked.readError}`)}</span>
                  </p>
                ) : null}
                {!picked.reading && !picked.readError ? (
                  <div className={styles.summary}>
                    {picked.meta?.thumbnail ? (
                      <img
                        className={styles.thumb}
                        src={picked.meta.thumbnail}
                        alt={t('newProject.summary.thumbnailAlt')}
                      />
                    ) : null}
                    <dl className={styles.summaryList}>
                      <dt>{t('projectView.file')}</dt>
                      <dd className="mono">{picked.file.name}</dd>
                      <dt>{t('newProject.summary.size')}</dt>
                      <dd>{formatBytes(picked.file.size)}</dd>
                      {picked.meta ? (
                        <>
                          <dt>{t('newProject.summary.duration')}</dt>
                          <dd>{formatDuration(picked.meta.duration)}</dd>
                        </>
                      ) : null}
                      {picked.meta?.width && picked.meta.height ? (
                        <>
                          <dt>{t('newProject.summary.resolution')}</dt>
                          <dd>{`${picked.meta.width}×${picked.meta.height}`}</dd>
                        </>
                      ) : null}
                    </dl>
                  </div>
                ) : null}
                {warnings.length > 0 ? (
                  <ul className={styles.warnings}>
                    {warnings.map((warning) => (
                      <li
                        key={warning.code}
                        className={`${styles.warning} ${warning.severity === 'error' ? styles.warningError : ''}`}
                        role={warning.severity === 'error' ? 'alert' : undefined}
                      >
                        <AlertIcon size={20} />
                        <span>{warningText(warning, t)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="muted">
                  {canRememberFiles()
                    ? t('newProject.fileAccessYes')
                    : t('newProject.fileAccessNo')}
                </p>
              </section>
            ) : null}
          </>
        ) : (
          <>
            <DropZone
              accept={ACCEPT_TRANSCRIPT}
              title={t('newProject.drop.transcriptTitle')}
              hint={t('newProject.drop.transcriptHint')}
              buttonLabel={t('newProject.drop.button')}
              onFile={(file, handle) => void handleFile(file, handle)}
            />
            <div>
              <label className="field-label" htmlFor="transcript-text">
                {t('newProject.transcript.label')}
              </label>
              <textarea
                id="transcript-text"
                className="field"
                value={transcript.text}
                placeholder={t('newProject.transcript.placeholder')}
                spellCheck={false}
                onChange={(event) =>
                  setTranscript((current) => ({ ...current, text: event.target.value }))
                }
              />
              <p className="field-hint" aria-live="polite">
                {transcript.text.trim() === ''
                  ? t('newProject.transcript.empty')
                  : transcript.fileName
                    ? `${t('newProject.transcript.fromFile', { name: transcript.fileName })} · ${t('newProject.transcript.detected', { format: transcriptFormat.toUpperCase() })}`
                    : t('newProject.transcript.detected', {
                        format: transcriptFormat.toUpperCase(),
                      })}
              </p>
            </div>
          </>
        )}

        <div>
          <label className="field-label" htmlFor="project-name">
            {t('newProject.fields.name')}
          </label>
          <input
            id="project-name"
            className="field"
            value={form.name}
            maxLength={200}
            onChange={(event) => set({ name: event.target.value })}
          />
        </div>

        <div className={styles.grid2}>
          <div>
            <label className="field-label" htmlFor="project-language">
              {t('newProject.fields.language')}
            </label>
            <select
              id="project-language"
              className="field"
              value={form.language}
              onChange={(event) => set({ language: event.target.value })}
            >
              <option value="auto">{t('newProject.fields.languageAuto')}</option>
              {LANGUAGES.map(([code, name]) => (
                <option key={code} value={code} lang={code}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="project-engine">
              {t('newProject.fields.engine')}
            </label>
            <select
              id="project-engine"
              className="field"
              value={form.engine}
              onChange={(event) => set({ engine: event.target.value as TranscriptionEngine })}
            >
              {TRANSCRIPTION_ENGINES.map((engine) => (
                <option key={engine} value={engine}>
                  {t(`newProject.engine.${engine}`)}
                </option>
              ))}
            </select>
          </div>
        </div>
        {remoteEngine ? <p className="muted">{t('newProject.engine.remoteWarning')}</p> : null}
        {form.engine === 'openai' ? (
          <p className="muted">{t('newProject.engine.openaiNote')}</p>
        ) : null}
        {localModel ? (
          <p className="muted">
            {t('newProject.engine.download', {
              size: formatBytes(WHISPER_MODELS[localModel].downloadBytes.wasm),
            })}
          </p>
        ) : null}

        <fieldset className={styles.group}>
          <legend>{t('newProject.fields.mode')}</legend>
          {(['heuristic', 'ai'] as const).map((value) => (
            <label key={value} className={styles.radio}>
              <input
                type="radio"
                name="ideas-mode"
                value={value}
                checked={form.ideasMode === value}
                onChange={() => set({ ideasMode: value })}
              />
              <span>{t(`newProject.mode.${value}`)}</span>
            </label>
          ))}
          {form.ideasMode === 'ai' && settings && !hasAiKey ? (
            <p className="muted">
              <RichText text={t('newProject.mode.noKey')} />
            </p>
          ) : null}
        </fieldset>

        <fieldset className={styles.group}>
          <legend>{t('newProject.fields.lengthTitle')}</legend>
          <div className={styles.grid2}>
            <div>
              <label className="field-label" htmlFor="len-min">
                {t('newProject.fields.lengthMin')}
              </label>
              <input
                id="len-min"
                className="field"
                type="number"
                inputMode="numeric"
                min={10}
                max={90}
                value={form.minLen}
                onChange={(event) => set({ minLen: Number(event.target.value) })}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="len-max">
                {t('newProject.fields.lengthMax')}
              </label>
              <input
                id="len-max"
                className="field"
                type="number"
                inputMode="numeric"
                min={10}
                max={90}
                value={form.maxLen}
                onChange={(event) => set({ maxLen: Number(event.target.value) })}
              />
            </div>
          </div>
          <p className="field-hint">{t('newProject.fields.lengthHint')}</p>
        </fieldset>

        <div className={styles.grid2}>
          <fieldset className={styles.group}>
            <legend>{t('newProject.fields.count')}</legend>
            <label className={styles.radio}>
              <input
                type="radio"
                name="idea-count"
                checked={form.countAuto}
                onChange={() => set({ countAuto: true })}
              />
              <span>{t('newProject.fields.countAuto')}</span>
            </label>
            <label className={styles.radio}>
              <input
                type="radio"
                name="idea-count"
                checked={!form.countAuto}
                onChange={() => set({ countAuto: false })}
              />
              <span>{t('newProject.fields.countCustom')}</span>
            </label>
            {!form.countAuto ? (
              <input
                className="field"
                type="number"
                inputMode="numeric"
                min={1}
                max={200}
                aria-label={t('newProject.fields.count')}
                value={form.count}
                onChange={(event) => set({ count: Number(event.target.value) })}
              />
            ) : null}
          </fieldset>
          <div>
            <label className="field-label" htmlFor="project-style">
              {t('newProject.fields.style')}
            </label>
            <select
              id="project-style"
              className="field"
              value={form.style}
              onChange={(event) => set({ style: event.target.value as IdeaStyle })}
            >
              {IDEA_STYLES.map((style) => (
                <option key={style} value={style}>
                  {t(`newProject.style.${style}`)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error ? (
          <p className={`${styles.bar} ${styles.barError}`} role="alert">
            {error}
          </p>
        ) : null}

        {/* Con un video o audio, "Analizar" abre la pantalla de procesamiento y arranca la transcripción.
            Con una transcripción, las ideas se generan al abrir el proyecto (pantalla de ideas). */}
        <div className={styles.formActions}>
          <button type="submit" className="btn btn-primary btn-lg" disabled={!canSubmit}>
            {submitting
              ? t('newProject.creating')
              : mode === 'media'
                ? t('newProject.analyze')
                : t('newProject.submit')}
          </button>
          {mode === 'media' ? (
            <button
              type="button"
              className="btn btn-secondary btn-lg"
              disabled={!canSubmit}
              onClick={() => void submit(null, 'create')}
            >
              {t('newProject.createOnly')}
            </button>
          ) : null}
          <Link className="btn btn-secondary btn-lg" to="/app">
            {t('newProject.cancel')}
          </Link>
        </div>
        {mode === 'media' ? <p className="muted">{t('newProject.createOnlyHint')}</p> : null}
      </form>
    </div>
  );
}
