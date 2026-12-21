import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useBlocker, useParams } from 'react-router';
import { useStore } from 'zustand/react';
import { createStore } from 'zustand/vanilla';
import { makeEnergyScorer } from '@/core/audio-energy';
import { buildCaptions, captionLayout, editBlockText, type CaptionBlock } from '@/core/captions';
import {
  clipWords,
  defaultEdits,
  editsOf,
  editsToStore,
  endOfWord,
  isTrimmed,
  nearestEndWord,
  nearestStartWord,
  normalizeEdits,
  sameEdits,
  startOfWord,
  withRange,
  wordIndexAt,
  type ClipRange,
} from '@/core/clip';
import type { Size } from '@/core/crop';
import { formatDuration, formatPreciseTime, parsePreciseTime } from '@/core/format';
import { commit, redo, startHistory, undo } from '@/core/history';
import { newId } from '@/core/id';
import { isDiscarded, isSelected, type IdeaPatch } from '@/core/idea-actions';
import { duplicateIdea, splitIdea } from '@/core/idea-copies';
import { describeRange } from '@/core/ideas';
import { flattenWords } from '@/core/sentences';
import type { ClipEdits, Idea, Project, Transcript } from '@/core/types';
import { useT } from '@/i18n/use-t';
import {
  LimitError,
  NotFoundError,
  getEnergyTrack,
  getProject,
  getStoredTranscript,
  insertIdea,
  listIdeas,
  updateIdea,
} from '@/storage/db';
import { Dialog } from '@/ui/components/Dialog';
import {
  CopyIcon,
  DownloadIcon,
  KeyboardIcon,
  PauseIcon,
  PlayIcon,
  RedoIcon,
  UndoIcon,
} from '@/ui/components/icons';
import { ShortcutsDialog, type Shortcut } from '@/ui/components/ShortcutsDialog';
import { VideoSourceNotice } from '@/ui/components/VideoSourceNotice';
import { CaptionPanel } from '@/ui/editor/CaptionPanel';
import { ClipPreview } from '@/ui/editor/ClipPreview';
import { createClock, type EditorClock } from '@/ui/editor/clock';
import { FramePanel } from '@/ui/editor/FramePanel';
import { Timeline, type Edge } from '@/ui/editor/Timeline';
import { useClipAudio } from '@/ui/editor/use-clip-audio';
import { useClipPlayer } from '@/ui/editor/use-clip-player';
import { WordPicker } from '@/ui/editor/WordPicker';
import { useAsync } from '@/ui/lib/use-async';
import { usePageTitle } from '@/ui/lib/use-page-title';
import { useVideoSource } from '@/ui/lib/use-video-source';
import styles from '@/ui/editor/Editor.module.css';

type Loaded = { project: Project; idea: Idea; transcript: Transcript | undefined };
type Message = { kind: 'ok' | 'error'; text: string; link?: { to: string; label: string } };

const SHORTCUTS: readonly Shortcut[] = [
  { key: 'space', text: 'shortcuts.playClip' },
  { key: 'I', text: 'shortcuts.startHere' },
  { key: 'O', text: 'shortcuts.endHere' },
  { key: 'Ctrl+Z', text: 'shortcuts.undo' },
  { key: 'Ctrl+Shift+Z', text: 'shortcuts.redo' },
  { key: 'Ctrl+S', text: 'shortcuts.save' },
  { key: '?', text: 'shortcuts.help' },
];

/** La línea de tiempo muestra entre 4 s y 10 min. */
const MIN_VIEW_SECONDS = 4;
const MAX_VIEW_SECONDS = 600;

function makeView(range: ClipRange, seconds: number, duration: number): ClipRange {
  const length = Math.min(
    Math.max(seconds, range.end - range.start + 1, MIN_VIEW_SECONDS),
    Math.max(MAX_VIEW_SECONDS, range.end - range.start + 1),
    duration,
  );
  const center = (range.start + range.end) / 2;
  const start = Math.max(0, Math.min(center - length / 2, duration - length));
  return { start, end: start + length };
}
const fitView = (range: ClipRange, duration: number) =>
  makeView(range, (range.end - range.start) * 1.4 + 4, duration);

/** El editor de un clip: carga la idea y deja que `Editor` se encargue del resto. */
export function Component() {
  const t = useT();
  const { id = '', ideaId = '' } = useParams();
  usePageTitle('pages.editor');

  const load = useCallback(async (): Promise<Loaded | null> => {
    const [project, stored, ideas] = await Promise.all([
      getProject(id),
      getStoredTranscript(id),
      listIdeas(id),
    ]);
    const idea = ideas.find((item) => item.id === ideaId);
    return project && idea ? { project, idea, transcript: stored?.parsed } : null;
  }, [id, ideaId]);
  const { data, error, loading } = useAsync(load);

  if (error) {
    return (
      <p className={styles.error} role="alert">
        {t('common.loadError')}
      </p>
    );
  }
  if (data === undefined || loading || (data && data.idea.id !== ideaId)) {
    return <p role="status">{t('common.loading')}</p>;
  }
  if (data === null) {
    return (
      <div className={styles.stack}>
        <h1 className={styles.title}>{t('editor.notFoundTitle')}</h1>
        <p className="lead">{t('editor.notFoundText')}</p>
        <div>
          <Link className="btn btn-primary" to={`/app/p/${id}`}>
            {t('editor.back')}
          </Link>
        </div>
      </div>
    );
  }
  return <Editor key={data.idea.id} {...data} />;
}

function PlayButton({ clock, onToggle }: { clock: EditorClock; onToggle: () => void }) {
  const t = useT();
  const playing = useStore(clock, (state) => state.playing);
  return (
    <button type="button" className="btn btn-primary" onClick={onToggle}>
      {playing ? <PauseIcon size={18} /> : <PlayIcon size={18} />}{' '}
      {t(playing ? 'editor.preview.pause' : 'editor.preview.play')}
    </button>
  );
}

function ClipClock({ clock, range }: { clock: EditorClock; range: ClipRange }) {
  const seconds = useStore(clock, (state) =>
    Math.max(0, Math.min(state.time, range.end) - range.start).toFixed(1),
  );
  return (
    <span className="mono" aria-hidden="true">
      {seconds} / {(range.end - range.start).toFixed(1)} s
    </span>
  );
}

/** Un tiempo escrito a mano. Se aplica al salir del campo o con Enter; si no se entiende, vuelve al anterior. */
function TimeField({
  label,
  value,
  onApply,
}: {
  label: string;
  value: number;
  onApply: (seconds: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  function apply() {
    const seconds = draft === null ? null : parsePreciseTime(draft);
    if (seconds !== null && seconds !== value) onApply(seconds);
    setDraft(null);
  }
  return (
    <label className={styles.control}>
      <span className="field-label">{label}</span>
      <input
        className="field mono"
        value={draft ?? formatPreciseTime(value)}
        spellCheck={false}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={apply}
        onKeyDown={(event) => {
          if (event.key === 'Enter') apply();
          else if (event.key === 'Escape') setDraft(null);
        }}
      />
    </label>
  );
}

function Editor({ project, idea: loadedIdea, transcript }: Loaded) {
  const t = useT();
  const [idea, setIdea] = useState(loadedIdea);
  const words = useMemo(() => (transcript ? flattenWords(transcript) : []), [transcript]);
  const duration = project.source.duration || transcript?.duration || loadedIdea.end;

  // ---------- Ediciones: viven en memoria (con su historial) hasta que la persona guarda ----------
  const [history] = useState(() => createStore(() => startHistory(editsOf(loadedIdea, duration))));
  const edits = useStore(history, (state) => state.present);
  const canUndo = useStore(history, (state) => state.past.length > 0);
  const canRedo = useStore(history, (state) => state.future.length > 0);
  const [saved, setSaved] = useState(edits);
  const dirty = !sameEdits(edits, saved);

  const change = useCallback(
    (next: ClipEdits, gesture?: string) => {
      // Un arrastre es un solo paso dure lo que dure; los demás gestos se agrupan solo si van seguidos.
      const now = gesture?.startsWith('drag-') ? 0 : Date.now();
      history.setState(commit(history.getState(), next, gesture ?? null, now), true);
    },
    [history],
  );
  const stepBack = () => history.setState(undo(history.getState()), true);
  const stepForward = () => history.setState(redo(history.getState()), true);

  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // ---------- Reproducción ----------
  const videoRef = useRef<HTMLVideoElement>(null);
  const [clock] = useState(() => createClock(edits.start));
  const range = useMemo(() => ({ start: edits.start, end: edits.end }), [edits.start, edits.end]);
  const player = useClipPlayer(videoRef, clock, range, duration);
  const { source, reconnect, pickFile } = useVideoSource(project);
  const ready = source.status === 'ready' ? source : null;
  const { width, height, kind } = project.source;
  const [picture, setPicture] = useState<Size | null>(
    kind === 'video' && width && height ? { width, height } : null,
  );

  // ---------- Subtítulos ----------
  const { style, fontSize, lines, textOverrides } = edits.captions;
  const blocks = useMemo(
    () => buildCaptions(words, range, captionLayout({ style, fontSize, lines }), textOverrides),
    [words, range, style, fontSize, lines, textOverrides],
  );
  const cues = useMemo(() => blocks.flatMap((block) => block.cues), [blocks]);
  function editCaption(block: CaptionBlock, text: string) {
    const overrides = editBlockText(words, block, text, textOverrides);
    change({ ...edits, captions: { ...edits.captions, textOverrides: overrides } });
  }

  // ---------- Recorte ----------
  const [exactMode, setExactMode] = useState(false);
  const exact = exactMode || words.length === 0;
  const clip = useMemo(() => clipWords(words, range), [words, range]);
  const [chosenView, setChosenView] = useState(() => fitView(range, duration));
  // Si el clip se sale de lo que se está viendo (deshacer, recortar por texto), la vista vuelve a encuadrarlo.
  const view = useMemo(() => {
    const visible = range.start >= chosenView.start - 1 && range.end <= chosenView.end + 1;
    return visible ? chosenView : fitView(range, duration);
  }, [chosenView, range, duration]);
  const audio = useClipAudio(project.id, ready?.file, view, duration);

  function trim(next: Partial<ClipRange>, gesture?: string): boolean {
    const result = withRange(edits, next, duration);
    if (result) change(result, gesture);
    return result !== null;
  }
  const tooShort = () => setMessage({ kind: 'error', text: t('editor.trim.tooShort') });

  function moveEdge(edge: Edge, time: number, gesture: string) {
    if (!trim({ [edge]: time }, gesture)) return;
    // Se ve el cuadro donde queda el corte.
    player.seek(edge === 'start' ? time : Math.max(0, time - 0.05));
  }
  function dragEdge(edge: Edge, time: number, gesture: string) {
    const snapped = exact
      ? time
      : edge === 'start'
        ? startOfWord(words, nearestStartWord(words, time))
        : endOfWord(words, nearestEndWord(words, time, duration), duration);
    moveEdge(edge, snapped, gesture);
  }
  function stepEdge(edge: Edge, direction: 1 | -1, large: boolean) {
    const gesture = `step-${edge}`;
    if (exact) {
      moveEdge(edge, edits[edge] + direction * (large ? 1 : 0.1), gesture);
      return;
    }
    const from = edge === 'start' ? clip.first : clip.last;
    const index = Math.min(words.length - 1, Math.max(0, from + direction * (large ? 5 : 1)));
    moveEdge(
      edge,
      edge === 'start' ? startOfWord(words, index) : endOfWord(words, index, duration),
      gesture,
    );
  }
  function trimToWords({ first, last }: { first?: number; last?: number }) {
    const done = trim({
      ...(first === undefined ? {} : { start: startOfWord(words, first) }),
      ...(last === undefined ? {} : { end: endOfWord(words, last, duration) }),
    });
    if (done) setMessage(null);
    else tooShort();
  }
  /** Atajos I y O: el borde va a la palabra que está sonando (o al instante exacto). */
  function trimAtPlayhead(edge: Edge) {
    const { time } = clock.getState();
    if (exact) {
      if (!trim({ [edge]: time })) tooShort();
      return;
    }
    const index = Math.max(0, wordIndexAt(words, time));
    trimToWords(edge === 'start' ? { first: index } : { last: index });
  }

  // ---------- Guardar, exportar, duplicar y dividir ----------
  function explain(failure: unknown): Message {
    if (failure instanceof LimitError) {
      return { kind: 'error', text: t('editor.error.limit', { max: failure.max }) };
    }
    if (failure instanceof NotFoundError) return { kind: 'error', text: t('editor.error.gone') };
    return { kind: 'error', text: t('ideas.actionError') };
  }

  async function run(action: () => Promise<Message>): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    try {
      setMessage(await action());
      return true;
    } catch (failure) {
      setMessage(explain(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const save = (done: string, patch: IdeaPatch = {}) =>
    run(async () => {
      const present = history.getState().present;
      setIdea(await updateIdea(idea.id, { ...patch, edits: editsToStore(idea, present) }));
      setSaved(present);
      return { kind: 'ok', text: done };
    });

  const linkTo = (target: Idea) => ({
    to: `/app/p/${project.id}/idea/${target.id}`,
    label: t('editor.openOther', { title: target.title }),
  });

  const duplicate = () =>
    run(async () => {
      const copy = duplicateIdea(idea, history.getState().present, {
        id: newId(),
        title: t('ideas.copyTitle', { title: idea.title }),
      });
      await insertIdea(copy);
      return { kind: 'ok', text: t('editor.done.duplicated'), link: linkTo(copy) };
    });

  const split = (wordIndex: number) =>
    run(async () => {
      if (!transcript) return { kind: 'error', text: t('editor.trim.tooShort') };
      const track = await getEnergyTrack(project.id);
      const energy = track ? (makeEnergyScorer(track) ?? undefined) : undefined;
      const parts = splitIdea(idea, history.getState().present, wordIndex, {
        words,
        duration,
        id: newId(),
        describe: (part) =>
          describeRange(transcript, part, { style: project.settings.style, energy }),
      });
      if (!parts) return { kind: 'error', text: t('editor.trim.tooShort') };
      const stored = editsToStore(idea, parts.first);
      await insertIdea(parts.second, { id: idea.id, patch: { edits: stored } });
      setIdea({ ...idea, edits: stored });
      change(parts.first);
      setSaved(parts.first);
      return { kind: 'ok', text: t('editor.done.split'), link: linkTo(parts.second) };
    });

  // ---------- Salir con cambios sin guardar ----------
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // ---------- Atajos ----------
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = target?.closest('input:not([type="range"], [type="checkbox"]), textarea');
      const key = event.key.toLowerCase();

      if (event.ctrlKey || event.metaKey) {
        if (key === 's') {
          event.preventDefault();
          // Al soltar el foco se aplica lo que se estaba escribiendo en un subtítulo o en un tiempo.
          if (typing) target?.blur();
          void save(t('editor.done.saved'));
        } else if (!typing && (key === 'z' || key === 'y')) {
          event.preventDefault();
          if (key === 'y' || event.shiftKey) stepForward();
          else stepBack();
        }
        return;
      }
      if (typing) return;
      if (key === ' ') {
        // Con el foco en un botón, un enlace o una casilla, Espacio ya hace lo suyo.
        if (target?.closest('button, a, summary, input[type="checkbox"]')) return;
        event.preventDefault();
        player.toggle();
      } else if (key === 'i') trimAtPlayhead('start');
      else if (key === 'o') trimAtPlayhead('end');
      else if (key === '?') {
        event.preventDefault();
        setShortcutsOpen(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // ---------- Pintado ----------
  const length = range.end - range.start;
  const zoom = (factor: number) =>
    setChosenView(makeView(range, (view.end - view.start) * factor, duration));
  const selected = isSelected(idea);
  const original = normalizeEdits(defaultEdits(idea), duration);

  return (
    <div className={styles.screen}>
      <div className={styles.head}>
        <div className={styles.headText}>
          <div>
            <Link className="btn btn-secondary btn-sm" to={`/app/p/${project.id}`}>
              {t('editor.back')}
            </Link>
          </div>
          <h1 className={styles.title}>{idea.title}</h1>
          <p className={styles.meta}>
            <span className="sr-only">
              {t('ideas.range', {
                start: formatPreciseTime(range.start),
                end: formatPreciseTime(range.end),
              })}
            </span>
            <span className="mono" aria-hidden="true">
              {formatPreciseTime(range.start)} → {formatPreciseTime(range.end)}
            </span>
            <span className="chip">{formatDuration(length)}</span>
            {selected ? <span className="chip">{t('ideas.badge.selected')}</span> : null}
            {isDiscarded(idea) ? <span className="chip">{t('ideas.badge.discarded')}</span> : null}
            <span className="chip" role="status">
              {t(dirty ? 'editor.unsaved' : 'editor.saved')}
            </span>
          </p>
          {isTrimmed({ ...idea, edits }) ? (
            <p className="field-hint">{t('ideas.trimmedScore', { score: idea.score })}</p>
          ) : null}
        </div>
        <div className={styles.row}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!canUndo}
            onClick={stepBack}
          >
            <UndoIcon size={16} /> {t('editor.undo')}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!canRedo}
            onClick={stepForward}
          >
            <RedoIcon size={16} /> {t('editor.redo')}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShortcutsOpen(true)}
          >
            <KeyboardIcon size={16} /> {t('ideas.shortcuts')}
          </button>
        </div>
      </div>

      <div className={styles.actionBar}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!dirty || busy}
          onClick={() => void save(t('editor.done.saved'))}
        >
          {t('editor.save')}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={() =>
            void save(t(selected ? 'editor.done.unqueued' : 'editor.done.queued'), {
              status: selected ? 'new' : 'selected',
            })
          }
        >
          <DownloadIcon size={18} /> {t(selected ? 'editor.removeExport' : 'editor.addExport')}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={() => void duplicate()}
        >
          <CopyIcon size={18} /> {t('ideas.duplicate')}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={sameEdits(edits, original)}
          onClick={() => change(original)}
        >
          {t('editor.reset')}
        </button>
      </div>

      {message ? (
        <p
          className={message.kind === 'error' ? styles.error : styles.ok}
          role={message.kind === 'error' ? 'alert' : 'status'}
        >
          {message.text}{' '}
          {message.link ? <Link to={message.link.to}>{message.link.label}</Link> : null}
        </p>
      ) : null}

      <div className={styles.layout}>
        <section className={styles.side} aria-labelledby="preview-title">
          <h2 id="preview-title" className="sr-only">
            {t('editor.preview.title')}
          </h2>
          <ClipPreview
            videoRef={videoRef}
            clock={clock}
            url={ready?.url}
            picture={picture}
            onPicture={setPicture}
            edits={edits}
            cues={cues}
            onCrop={(crop, gesture) => change({ ...edits, crop }, gesture)}
          />
          <div className={styles.transport}>
            <PlayButton clock={clock} onToggle={player.toggle} />
            <ClipClock clock={clock} range={range} />
          </div>
          <VideoSourceNotice
            source={source}
            noneText={t('editor.preview.transcriptOnly')}
            onReconnect={() => void reconnect()}
            onPick={pickFile}
          />
        </section>

        <div className={styles.main}>
          <section className={`card ${styles.panel}`} aria-labelledby="trim-title">
            <div className={styles.panelHead}>
              <h2 id="trim-title" className={styles.panelTitle}>
                {t('editor.trim.title')}
              </h2>
              <div className={styles.row} role="group" aria-label={t('editor.timeline.zoom')}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => zoom(0.5)}
                >
                  {t('editor.timeline.zoomIn')}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => zoom(2)}>
                  {t('editor.timeline.zoomOut')}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setChosenView(fitView(range, duration))}
                >
                  {t('editor.timeline.fit')}
                </button>
              </div>
            </div>
            <Timeline
              clock={clock}
              audio={audio}
              words={words}
              view={view}
              range={range}
              duration={duration}
              onSeek={player.seek}
              onDragEdge={dragEdge}
              onStepEdge={stepEdge}
            />
            {words.length > 0 ? (
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={exactMode}
                  onChange={(event) => setExactMode(event.target.checked)}
                />
                <span>{t('editor.trim.exact')}</span>
              </label>
            ) : null}
            {exact ? (
              <div className={styles.controls}>
                <TimeField
                  label={t('editor.trim.start')}
                  value={range.start}
                  onApply={(start) => {
                    if (!trim({ start })) tooShort();
                  }}
                />
                <TimeField
                  label={t('editor.trim.end')}
                  value={range.end}
                  onApply={(end) => {
                    if (!trim({ end })) tooShort();
                  }}
                />
              </div>
            ) : null}
            {words.length > 0 ? (
              <WordPicker
                words={words}
                clip={clip}
                clock={clock}
                onSeek={player.seek}
                onTrim={trimToWords}
                onSplit={(index) => void split(index)}
              />
            ) : (
              <p className="muted">{t('video.transcript.empty')}</p>
            )}
            {transcript?.wordTimings === 'estimated' ? (
              <p className="field-hint">{t('video.transcript.estimated')}</p>
            ) : null}
          </section>

          <section className={`card ${styles.panel}`} aria-labelledby="frame-title">
            <h2 id="frame-title" className={styles.panelTitle}>
              {t('editor.frame.title')}
            </h2>
            <FramePanel
              crop={edits.crop}
              picture={picture}
              onChange={(crop, gesture) => change({ ...edits, crop }, gesture)}
            />
          </section>

          <section className={`card ${styles.panel}`} aria-labelledby="captions-title">
            <h2 id="captions-title" className={styles.panelTitle}>
              {t('editor.captions.title')}
            </h2>
            <CaptionPanel
              edits={edits}
              blocks={blocks}
              onChange={change}
              onEditText={editCaption}
              onSeek={player.seek}
            />
          </section>

          <section className={`card ${styles.panel}`} aria-labelledby="hook-title">
            <h2 id="hook-title" className={styles.panelTitle}>
              {t('editor.hook.title')}
            </h2>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={edits.hookText !== undefined}
                onChange={(event) =>
                  change({
                    ...edits,
                    hookText: event.target.checked ? idea.title.slice(0, 120) : undefined,
                  })
                }
              />
              <span>{t('editor.hook.enable')}</span>
            </label>
            {edits.hookText !== undefined ? (
              <div className={styles.control}>
                <label className="field-label" htmlFor="hook-text">
                  {t('editor.hook.label')}
                </label>
                <input
                  id="hook-text"
                  className="field"
                  value={edits.hookText}
                  maxLength={120}
                  onChange={(event) => change({ ...edits, hookText: event.target.value }, 'hook')}
                />
              </div>
            ) : null}
          </section>
        </div>
      </div>

      <ShortcutsDialog
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        shortcuts={SHORTCUTS}
      />
      <Dialog
        open={blocker.state === 'blocked'}
        title={t('editor.leave.title')}
        onClose={() => {
          if (blocker.state === 'blocked') blocker.reset();
        }}
      >
        <p className="muted">{t('editor.leave.text')}</p>
        <div className={styles.dialogActions}>
          <button type="button" className="btn btn-secondary" onClick={() => blocker.reset?.()}>
            {t('editor.leave.stay')}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-danger-outline"
            onClick={() => blocker.proceed?.()}
          >
            {t('editor.leave.discard')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() =>
              void save(t('editor.done.saved')).then((done) =>
                done ? blocker.proceed?.() : blocker.reset?.(),
              )
            }
          >
            {t('editor.leave.save')}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
