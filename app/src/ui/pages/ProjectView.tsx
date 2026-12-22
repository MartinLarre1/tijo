import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { clipRange } from '@/core/clip';
import { formatDuration } from '@/core/format';
import { newId } from '@/core/id';
import { duplicateIdea } from '@/core/idea-copies';
import {
  discard,
  isDiscarded,
  restore,
  toggleFavorite,
  toggleSelected,
  type IdeaPatch,
} from '@/core/idea-actions';
import {
  availableTags,
  bestIdeaId,
  corpusCounts,
  DEFAULT_FILTER,
  filterIdeas,
  ideaText,
  stepActiveId,
  type IdeaFilter,
  type SortKey,
  type StatusFilter,
} from '@/core/idea-filters';
import { DEFAULT_SENSITIVITY_LEVEL, SENSITIVITY_LEVELS, resolveLanguage } from '@/core/ideas';
import { flattenWords } from '@/core/sentences';
import type { Idea, IdeasMode, Project, Transcript } from '@/core/types';
import { useT } from '@/i18n/use-t';
import type { IdeaProgress } from '@/providers/ideas/types';
import { LlmError } from '@/providers/llm/errors';
import {
  prepareTranscript,
  runAnalysis,
  type AiProblem,
  type AnalysisMode,
  type PreparedTranscript,
} from '@/storage/analysis';
import {
  LimitError,
  getProject,
  getStoredTranscript,
  insertIdea,
  listIdeas,
  updateIdea,
} from '@/storage/db';
import { getProcessingState, type ProcessingState } from '@/storage/processing';
import { DownloadIcon, GridIcon, KeyboardIcon, ListIcon, PlusIcon } from '@/ui/components/icons';
import { useAiGate } from '@/ui/components/AiGate';
import { IdeaCard } from '@/ui/components/IdeaCard';
import { PromptDialog } from '@/ui/components/Dialog';
import { RichText } from '@/ui/components/RichText';
import { ShortcutsDialog } from '@/ui/components/ShortcutsDialog';
import { TranscriptImport, type TranscriptSubmit } from '@/ui/components/TranscriptImport';
import { VideoPanel, type VideoPanelHandle } from '@/ui/components/VideoPanel';
import { aiProblemText } from '@/ui/lib/ai-messages';
import { tagLabel } from '@/ui/lib/idea-labels';
import { useAsync } from '@/ui/lib/use-async';
import { usePageTitle } from '@/ui/lib/use-page-title';
import { useVideoSource } from '@/ui/lib/use-video-source';
import styles from './Ideas.module.css';

type Loaded = {
  project: Project;
  transcript?: Transcript;
  hasRaw: boolean;
  ideas: Idea[];
  /** Trabajo de transcripción a medias (para ofrecer "Reanudar"). */
  processing: ProcessingState;
};

type Analysis = { kind: 'idle' } | ({ kind: 'running' } & IdeaProgress);
/** `rich`: el texto lleva enlaces (solo textos de i18n, nunca algo escrito por la persona). */
type Message = { kind: 'ok' | 'error'; text: string; rich?: boolean };
type View = 'list' | 'grid';

const SENSITIVITY_APPLY_DELAY_MS = 450;
const isWide = () => window.matchMedia('(min-width: 1000px)').matches;

/** Pantalla de un proyecto: carga lo guardado y deja que `IdeasScreen` se encargue del resto. */
export function Component() {
  const t = useT();
  const { id = '' } = useParams();
  usePageTitle('pages.project');

  const load = useCallback(async (): Promise<Loaded | null> => {
    const project = await getProject(id);
    if (!project) return null;
    const [stored, ideas, processing] = await Promise.all([
      getStoredTranscript(id),
      listIdeas(id),
      getProcessingState(id),
    ]);
    return {
      project,
      transcript: stored?.parsed,
      hasRaw: stored?.raw !== undefined,
      ideas,
      processing,
    };
  }, [id]);
  const { data, error, reload } = useAsync(load);

  if (error && data === undefined) {
    return (
      <p className={`${styles.status} ${styles.statusError}`} role="alert">
        {t('common.loadError')}
      </p>
    );
  }
  if (data === undefined) return <p role="status">{t('common.loading')}</p>;

  if (data === null) {
    return (
      <div className={styles.empty}>
        <h1 className={styles.title}>{t('projectView.notFoundTitle')}</h1>
        <p className="lead">{t('projectView.notFoundText')}</p>
        <Link className="btn btn-primary" to="/app">
          {t('projectView.back')}
        </Link>
      </div>
    );
  }
  return <IdeasScreen key={data.project.id} data={data} reload={reload} />;
}

function IdeasScreen({ data, reload }: { data: Loaded; reload: () => void }) {
  const t = useT();
  const { project, transcript } = data;

  // ---------- Datos locales: las acciones se ven al instante y se guardan en segundo plano ----------
  const [ideas, setIdeas] = useState(data.ideas);
  const [seen, setSeen] = useState(data);
  if (seen !== data) {
    setSeen(data);
    setIdeas(data.ideas);
  }

  const [filter, setFilter] = useState<IdeaFilter>(DEFAULT_FILTER);
  const [view, setView] = useState<View>('list');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [level, setLevel] = useState(DEFAULT_SENSITIVITY_LEVEL);
  const usesAi = project.settings.mode === 'ai';
  // Si la IA falló durante el procesamiento, esa pantalla lo cuenta al llegar aquí.
  const location = useLocation();
  const navigate = useNavigate();
  const arrivedWith = (location.state as { aiProblem?: AiProblem } | null)?.aiProblem;
  const [message, setMessage] = useState<Message | null>(() =>
    arrivedWith ? { kind: 'error', text: aiProblemText(t, arrivedWith), rich: true } : null,
  );
  useEffect(() => {
    // El aviso ya se mostró: que no reaparezca al recargar.
    if (arrivedWith) void navigate('.', { replace: true, state: null });
  }, [arrivedWith, navigate]);
  const { confirm: confirmAi, info: aiInfo, providerName: aiName, dialog: aiDialog } = useAiGate();
  const [analysis, setAnalysis] = useState<Analysis>({ kind: 'idle' });
  const [importOpen, setImportOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<Idea | null>(null);
  /** Un cambio de sensibilidad hecho mientras corría un análisis: espera su turno en vez de perderse. */
  const pendingLevel = useRef<number | null>(null);

  const panel = useRef<VideoPanelHandle>(null);
  const side = useRef<HTMLDivElement>(null);
  const controller = useRef<AbortController | null>(null);
  const sensitivityTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoStarted = useRef(false);
  const { source, reconnect, pickFile } = useVideoSource(project);

  // ---------- Transcripción derivada ----------
  const words = useMemo(() => (transcript ? flattenWords(transcript) : []), [transcript]);
  const lang = useMemo(() => (transcript ? resolveLanguage(transcript) : 'und'), [transcript]);
  const corpus = useMemo(() => corpusCounts(words, lang), [words, lang]);
  const textOf = useCallback((idea: Idea) => ideaText(idea, words), [words]);

  const isMedia = project.source.kind !== 'transcript';
  const duration = project.source.duration || transcript?.duration || 0;
  const visible = useMemo(() => filterIdeas(ideas, filter, textOf), [ideas, filter, textOf]);
  const best = useMemo(() => bestIdeaId(ideas), [ideas]);
  const tags = useMemo(() => availableTags(ideas), [ideas]);
  const activeCount = ideas.filter((idea) => !isDiscarded(idea)).length;
  const filtered =
    filter.status !== DEFAULT_FILTER.status || filter.tag !== null || filter.query.trim() !== '';
  const activeIdea = ideas.find((idea) => idea.id === activeId);

  // ---------- Análisis ----------
  const execute = useCallback(
    async (
      mode: AnalysisMode,
      options: {
        level?: number;
        ideasMode?: IdeasMode;
        replace?: { transcript: PreparedTranscript; note: string };
      } = {},
    ) => {
      if (controller.current) return;
      const abort = new AbortController();
      controller.current = abort;
      setMessage(null);
      setAnalysis({ kind: 'running', fraction: 0, stage: 'segmenting' });
      try {
        // Con una transcripción nueva, nada se guarda hasta terminar: si se cancela, todo sigue como estaba.
        const outcome = await runAnalysis(project.id, {
          mode,
          sensitivityLevel: options.level,
          replaceTranscript: options.replace?.transcript,
          ideasMode: options.ideasMode,
          ai: {
            // Rehacer las ideas con el deslizador o con un botón vuelve a costar: ahí se pregunta siempre.
            confirm: (estimate, target) =>
              confirmAi(
                estimate,
                target,
                options.level !== undefined || options.ideasMode !== undefined,
              ),
          },
          signal: abort.signal,
          onProgress: (progress) => setAnalysis({ kind: 'running', ...progress }),
        });
        if (outcome.status !== 'ok') {
          const code = outcome.status === 'noTranscript' ? 'empty' : outcome.status;
          setMessage({ kind: 'error', text: t(`transcriptImport.error.${code}`) });
        } else if (outcome.aiProblem) {
          setMessage({ kind: 'error', text: aiProblemText(t, outcome.aiProblem), rich: true });
        } else if (options.replace) {
          setMessage({ kind: 'ok', text: options.replace.note });
        } else if (mode === 'more') {
          setMessage({
            kind: 'ok',
            text:
              outcome.added === 0
                ? t('projectView.moreNone')
                : outcome.added === 1
                  ? t('projectView.moreAddedOne')
                  : t('projectView.moreAddedMany', { n: outcome.added }),
          });
        } else if (options.level !== undefined || options.ideasMode !== undefined) {
          setMessage({ kind: 'ok', text: t('projectView.refreshed') });
        }
      } catch (failure) {
        const cancelled = failure instanceof DOMException && failure.name === 'AbortError';
        setMessage(
          cancelled
            ? { kind: 'ok', text: t('projectView.cancelled') }
            : failure instanceof LlmError
              ? {
                  kind: 'error',
                  text: t('ai.kept', { reason: t(`ai.error.${failure.kind}`) }),
                  rich: true,
                }
              : {
                  kind: 'error',
                  text: t('projectView.failed', {
                    details: failure instanceof Error ? failure.message : String(failure),
                  }),
                },
        );
      } finally {
        controller.current = null;
        setAnalysis({ kind: 'idle' });
        reload();
      }
    },
    [confirmAi, project.id, reload, t],
  );

  // Un proyecto creado con el texto pegado trae la transcripción sin interpretar: se analiza al abrirlo (una vez).
  useEffect(() => {
    if (autoStarted.current || data.transcript || !data.hasRaw) return;
    autoStarted.current = true;
    void execute('replace');
  }, [data.transcript, data.hasRaw, execute]);

  // Al salir de la pantalla se cancela lo que esté corriendo y se descartan los cambios de sensibilidad pendientes.
  useEffect(
    () => () => {
      controller.current?.abort();
      if (sensitivityTimer.current) clearTimeout(sensitivityTimer.current);
    },
    [],
  );

  function changeSensitivity(next: number) {
    setLevel(next);
    if (sensitivityTimer.current) clearTimeout(sensitivityTimer.current);
    sensitivityTimer.current = setTimeout(() => {
      // Si ya hay un análisis en curso, el cambio espera su turno en vez de perderse en silencio.
      if (controller.current) pendingLevel.current = next;
      else void execute('replace', { level: next });
    }, SENSITIVITY_APPLY_DELAY_MS);
  }

  // Cuando termina un análisis, se aplica el último cambio de sensibilidad que llegó mientras corría.
  useEffect(() => {
    const next = pendingLevel.current;
    if (next === null || analysis.kind !== 'idle') return;
    pendingLevel.current = null;
    void execute('replace', { level: next });
  }, [analysis.kind, execute]);

  function importTranscript(submitted: TranscriptSubmit) {
    const prepared = prepareTranscript(submitted.text, submitted.fileName);
    if (!prepared.ok) {
      setMessage({ kind: 'error', text: t(`transcriptImport.error.${prepared.error}`) });
      return;
    }
    const warnings = prepared.warnings.map((code) => t(`transcriptImport.warning.${code}`));
    const note = [
      t('projectView.imported', { n: prepared.transcript.parsed.segments.length }),
      ...warnings,
    ].join(' ');
    void execute('replace', { replace: { transcript: prepared.transcript, note } });
  }

  // ---------- Acciones sobre las ideas ----------
  const patchIdea = useCallback(
    async (idea: Idea, patch: IdeaPatch) => {
      setIdeas((list) => list.map((item) => (item.id === idea.id ? { ...item, ...patch } : item)));
      try {
        await updateIdea(idea.id, patch);
      } catch {
        setIdeas((list) => list.map((item) => (item.id === idea.id ? idea : item)));
        setMessage({ kind: 'error', text: t('ideas.actionError') });
      }
    },
    [t],
  );
  const onFavorite = useCallback(
    (idea: Idea) => void patchIdea(idea, toggleFavorite(idea)),
    [patchIdea],
  );
  const onSelect = useCallback(
    (idea: Idea) => void patchIdea(idea, toggleSelected(idea)),
    [patchIdea],
  );
  const onDiscard = useCallback(
    (idea: Idea) => void patchIdea(idea, isDiscarded(idea) ? restore() : discard()),
    [patchIdea],
  );

  const duplicate = useCallback(
    async (idea: Idea) => {
      const title = t('ideas.copyTitle', { title: idea.title });
      const copy = duplicateIdea(idea, idea.edits, { id: newId(), title });
      try {
        await insertIdea(copy);
        setIdeas((list) => [...list, copy]);
        setMessage({ kind: 'ok', text: t('ideas.duplicated', { title: copy.title }) });
      } catch (failure) {
        setMessage({
          kind: 'error',
          text:
            failure instanceof LimitError
              ? t('editor.error.limit', { max: failure.max })
              : t('ideas.actionError'),
        });
      }
    },
    [t],
  );

  const onDuplicate = useCallback((idea: Idea) => void duplicate(idea), [duplicate]);

  const activate = useCallback((idea: Idea) => {
    setActiveId(idea.id);
    panel.current?.seek(clipRange(idea).start);
  }, []);
  const preview = useCallback((idea: Idea) => {
    setActiveId(idea.id);
    panel.current?.preview(idea);
    // En pantallas angostas el video queda arriba de la lista: se lleva a la vista.
    if (!isWide()) side.current?.scrollIntoView({ block: 'start' });
  }, []);
  const selectFromMarker = useCallback(
    (id: string) => {
      const idea = ideas.find((item) => item.id === id);
      if (!idea) return;
      activate(idea);
      document.getElementById(`idea-${id}`)?.scrollIntoView({ block: 'nearest' });
    },
    [ideas, activate],
  );

  // ---------- Atajos de teclado ----------
  useEffect(() => {
    function step(delta: 1 | -1) {
      const id = stepActiveId(visible, activeId, delta);
      if (id) selectFromMarker(id);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;

      const key = event.key.toLowerCase();
      if (key === ' ') {
        // Con el foco en un botón, un enlace o el propio video, Espacio ya hace lo suyo.
        if (target?.closest('button, a, summary, video, [role="button"], [role="slider"]')) return;
        event.preventDefault();
        panel.current?.togglePlay();
      } else if (key === 'j') step(1);
      else if (key === 'k') step(-1);
      else if (key === '?') {
        event.preventDefault();
        setShortcutsOpen(true);
      } else if (activeIdea) {
        if (key === 'f') void patchIdea(activeIdea, toggleFavorite(activeIdea));
        else if (key === 'e') void patchIdea(activeIdea, toggleSelected(activeIdea));
        else if (key === 'd')
          void patchIdea(activeIdea, isDiscarded(activeIdea) ? restore() : discard());
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, activeId, activeIdea, selectFromMarker, patchIdea]);

  // ---------- Pintado ----------
  const running = analysis.kind === 'running';
  const hasTranscript = transcript !== undefined;
  const summary =
    activeCount === 0
      ? t('projectView.summaryNone')
      : activeCount === 1
        ? t('projectView.summaryOne', { duration: formatDuration(duration) })
        : t('projectView.summaryMany', { n: activeCount, duration: formatDuration(duration) });

  const setFilterField = <K extends keyof IdeaFilter>(key: K, value: IdeaFilter[K]) =>
    setFilter((previous) => ({ ...previous, [key]: value }));

  return (
    <div className={styles.screen}>
      <div className={styles.head}>
        <div className={styles.headText}>
          <div>
            <Link className="btn btn-secondary btn-sm" to="/app">
              {t('projectView.back')}
            </Link>
          </div>
          <h1 className={styles.title}>{project.name}</h1>
          <p className="muted">
            {t(`projects.kind.${project.source.kind}`)} ·{' '}
            <span className="mono">{project.source.fileName}</span>
          </p>
          <p className={styles.summary} role="status">
            {summary}
          </p>
        </div>
        <div className={styles.headActions}>
          <Link className="btn btn-primary btn-sm" to={`/app/p/${project.id}/exportar`}>
            <DownloadIcon size={16} />{' '}
            {t('projectView.exportQueue', {
              n: ideas.filter((idea) => idea.status === 'selected').length,
            })}
          </Link>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShortcutsOpen(true)}
          >
            <KeyboardIcon size={16} /> {t('ideas.shortcuts')}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={running}
            onClick={() => setImportOpen(true)}
          >
            {hasTranscript ? t('projectView.replaceTranscript') : t('projectView.addTranscript')}
          </button>
        </div>
      </div>

      {message ? (
        <p
          className={`${styles.status} ${message.kind === 'error' ? styles.statusError : ''}`}
          role={message.kind === 'error' ? 'alert' : 'status'}
        >
          {message.rich ? <RichText text={message.text} /> : message.text}
        </p>
      ) : null}

      <div className={styles.layout}>
        <section className={styles.main} aria-labelledby="ideas-heading">
          <h2 id="ideas-heading" className="sr-only">
            {t('ideas.listLabel')}
          </h2>
          {running ? (
            <div className={styles.working} role="group" aria-labelledby="analysis-title">
              <h2 id="analysis-title" className="sr-only">
                {t('projectView.analyzingTitle')}
              </h2>
              <p>{t(`projectView.stage.${analysis.stage}`)}</p>
              {aiInfo && (analysis.stage === 'asking' || analysis.stage === 'ranking') ? (
                <p className="muted">{aiInfo}</p>
              ) : null}
              {analysis.waitSeconds ? (
                <p role="status">
                  {t('ai.wait', { provider: aiName, seconds: analysis.waitSeconds })}
                </p>
              ) : null}
              <progress
                max={100}
                value={Math.round(analysis.fraction * 100)}
                aria-label={t('projectView.analyzingLabel')}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => controller.current?.abort()}
              >
                {t('projectView.cancelAnalysis')}
              </button>
            </div>
          ) : null}

          {!hasTranscript && !running && !data.hasRaw ? (
            <div className={styles.empty}>
              <h2 className={styles.ideaTitle}>{t('projectView.noTranscriptTitle')}</h2>
              {isMedia ? (
                <>
                  <p className="muted">{t('projectView.noTranscriptMediaText')}</p>
                  {data.processing.audio !== null || data.processing.transcribedBlocks > 0 ? (
                    <p className="muted" role="status">
                      {t('projectView.resumeInfo', {
                        audio: data.processing.audio?.done ?? 0,
                        total: data.processing.audio?.total ?? 0,
                        transcribed: data.processing.transcribedBlocks,
                      })}
                    </p>
                  ) : null}
                  <div className={styles.headActions}>
                    <Link className="btn btn-primary" to={`/app/p/${project.id}/procesando`}>
                      {data.processing.audio !== null || data.processing.transcribedBlocks > 0
                        ? t('projectView.resumeTranscription')
                        : t('projectView.transcribe')}
                    </Link>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setImportOpen(true)}
                    >
                      {t('projectView.addTranscript')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="muted">{t('projectView.noTranscriptText')}</p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setImportOpen(true)}
                  >
                    {t('projectView.addTranscript')}
                  </button>
                </>
              )}
            </div>
          ) : null}

          {!hasTranscript && !running && data.hasRaw ? (
            <div className={styles.empty}>
              <h2 className={styles.ideaTitle}>{t('projectView.analyzeTitle')}</h2>
              <p className="muted">{t('projectView.analyzeText')}</p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void execute('replace')}
              >
                {t('projectView.analyze')}
              </button>
            </div>
          ) : null}

          {hasTranscript || ideas.length > 0 ? (
            <>
              <div className={styles.controls} role="group" aria-label={t('ideas.filters')}>
                <div className={styles.control}>
                  <label className="field-label" htmlFor="sort">
                    {t('ideas.sort.label')}
                  </label>
                  <select
                    id="sort"
                    className="field"
                    value={filter.sort}
                    onChange={(event) => setFilterField('sort', event.target.value as SortKey)}
                  >
                    <option value="score">{t('ideas.sort.score')}</option>
                    <option value="order">{t('ideas.sort.order')}</option>
                    <option value="duration">{t('ideas.sort.duration')}</option>
                  </select>
                </div>
                <div className={styles.control}>
                  <label className="field-label" htmlFor="show">
                    {t('ideas.show.label')}
                  </label>
                  <select
                    id="show"
                    className="field"
                    value={filter.status}
                    onChange={(event) =>
                      setFilterField('status', event.target.value as StatusFilter)
                    }
                  >
                    <option value="active">{t('ideas.show.active')}</option>
                    <option value="all">{t('ideas.show.all')}</option>
                    <option value="favorites">{t('ideas.show.favorites')}</option>
                    <option value="selected">{t('ideas.show.selected')}</option>
                    <option value="discarded">{t('ideas.show.discarded')}</option>
                  </select>
                </div>
                {tags.length > 0 ? (
                  <div className={styles.control}>
                    <label className="field-label" htmlFor="tag">
                      {t('ideas.tag.label')}
                    </label>
                    <select
                      id="tag"
                      className="field"
                      value={filter.tag ?? ''}
                      onChange={(event) => setFilterField('tag', event.target.value || null)}
                    >
                      <option value="">{t('ideas.tag.all')}</option>
                      {tags.map((tag) => (
                        <option key={tag} value={tag}>
                          {tagLabel(t, tag)}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                <div className={`${styles.control} ${styles.controlWide}`}>
                  <label className="field-label" htmlFor="search">
                    {t('ideas.search.label')}
                  </label>
                  <input
                    id="search"
                    className="field"
                    type="search"
                    value={filter.query}
                    placeholder={t('ideas.search.placeholder')}
                    onChange={(event) => setFilterField('query', event.target.value)}
                  />
                </div>
              </div>

              <div className={styles.controlsRow}>
                <div className={styles.viewToggle} role="group" aria-label={t('ideas.view.label')}>
                  <button
                    type="button"
                    className={styles.viewButton}
                    aria-pressed={view === 'list'}
                    onClick={() => setView('list')}
                  >
                    <ListIcon size={16} /> {t('ideas.view.list')}
                  </button>
                  <button
                    type="button"
                    className={styles.viewButton}
                    aria-pressed={view === 'grid'}
                    onClick={() => setView('grid')}
                  >
                    <GridIcon size={16} /> {t('ideas.view.grid')}
                  </button>
                </div>
                <div className={styles.askButtons}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={running || !hasTranscript}
                    onClick={() => void execute('more')}
                  >
                    <PlusIcon size={16} /> {t('ideas.more')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={running || !hasTranscript}
                    onClick={() => void execute('replace', { level, ideasMode: 'ai' })}
                  >
                    {usesAi ? t('projectView.askAgain') : t('projectView.useAi')}
                  </button>
                  {usesAi ? (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={running || !hasTranscript}
                      onClick={() => void execute('replace', { level, ideasMode: 'heuristic' })}
                    >
                      {t('projectView.useRules')}
                    </button>
                  ) : null}
                </div>
                <div className={styles.sensitivity}>
                  <label className="field-label" htmlFor="sensitivity">
                    {t('ideas.sensitivity.label')}
                  </label>
                  <input
                    id="sensitivity"
                    type="range"
                    min={0}
                    max={SENSITIVITY_LEVELS - 1}
                    step={1}
                    value={level}
                    disabled={!hasTranscript}
                    aria-valuetext={t('ideas.sensitivity.value', {
                      level: level + 1,
                      max: SENSITIVITY_LEVELS,
                    })}
                    aria-describedby="sensitivity-hint"
                    onChange={(event) => changeSensitivity(Number(event.target.value))}
                  />
                  <div className={styles.sensitivityScale} aria-hidden="true">
                    <span>{t('ideas.sensitivity.low')}</span>
                    <span>{t('ideas.sensitivity.high')}</span>
                  </div>
                  <p id="sensitivity-hint" className="field-hint">
                    {t('ideas.sensitivity.hint')}
                  </p>
                </div>
              </div>

              {filtered ? (
                <p className={styles.shown}>
                  {t('projectView.shown', { shown: visible.length, total: ideas.length })}
                </p>
              ) : null}

              {visible.length > 0 ? (
                <ol className={styles.list} data-view={view} aria-label={t('ideas.listLabel')}>
                  {visible.map((idea) => (
                    <IdeaCard
                      key={idea.id}
                      idea={idea}
                      best={idea.id === best}
                      active={idea.id === activeId}
                      words={words}
                      lang={lang}
                      corpus={corpus}
                      query={filter.query}
                      onActivate={activate}
                      onPreview={preview}
                      onFavorite={onFavorite}
                      onSelect={onSelect}
                      onDiscard={onDiscard}
                      onRename={setRenameTarget}
                      onDuplicate={onDuplicate}
                    />
                  ))}
                </ol>
              ) : ideas.length > 0 ? (
                <div className={styles.empty}>
                  <p>{t('ideas.noMatch')}</p>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setFilter(DEFAULT_FILTER)}
                  >
                    {t('ideas.clearFilters')}
                  </button>
                </div>
              ) : !running ? (
                <div className={styles.empty}>
                  <h2 className={styles.ideaTitle}>{t('projectView.noIdeasTitle')}</h2>
                  <p className="muted">{t('projectView.noIdeasText')}</p>
                </div>
              ) : null}
            </>
          ) : null}
        </section>

        <div className={styles.side} ref={side}>
          <VideoPanel
            ref={panel}
            source={source}
            onReconnect={() => void reconnect()}
            onPick={pickFile}
            ideas={ideas}
            activeId={activeId}
            bestId={best}
            duration={duration}
            segments={transcript?.segments}
            language={transcript?.language ?? 'auto'}
            timingsEstimated={transcript?.wordTimings === 'estimated'}
            onSelectIdea={selectFromMarker}
          />
        </div>
      </div>

      <p className="sr-only" role="status">
        {activeIdea?.title ?? ''}
      </p>

      <TranscriptImport
        open={importOpen}
        hasTranscript={hasTranscript}
        busy={running}
        onCancel={() => setImportOpen(false)}
        onSubmit={(submitted) => {
          setImportOpen(false);
          importTranscript(submitted);
        }}
      />
      {aiDialog}
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <PromptDialog
        open={renameTarget !== null}
        title={t('ideas.renameTitle')}
        label={t('ideas.renameLabel')}
        initialValue={renameTarget?.title ?? ''}
        confirmLabel={t('ideas.renameConfirm')}
        onCancel={() => setRenameTarget(null)}
        onSubmit={(value) => {
          if (renameTarget) void patchIdea(renameTarget, { title: value });
          setRenameTarget(null);
        }}
      />
    </div>
  );
}
