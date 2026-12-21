import { useMemo, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { useStore } from 'zustand/react';
import type { ClipRange } from '@/core/clip';
import { formatPreciseTime, formatTimecode } from '@/core/format';
import { wordsInRange } from '@/core/idea-filters';
import type { FlatWord } from '@/core/sentences';
import { peaks, waveformPath } from '@/core/waveform';
import { useT } from '@/i18n/use-t';
import type { EditorClock } from './clock';
import styles from './Editor.module.css';
import type { ClipAudio } from './use-clip-audio';

export type Edge = 'start' | 'end';

type Props = {
  clock: EditorClock;
  audio: ClipAudio;
  words: readonly FlatWord[];
  /** Tramo del video que se ve en la línea de tiempo. */
  view: ClipRange;
  range: ClipRange;
  duration: number;
  onSeek: (time: number) => void;
  /** Arrastrar un borde hasta `time`. */
  onDragEdge: (edge: Edge, time: number, gesture: string) => void;
  /** Mover un borde con el teclado, un paso (o uno grande) en una dirección. */
  onStepEdge: (edge: Edge, direction: 1 | -1, large: boolean) => void;
};

const COLUMNS = 900;

function Playhead({ clock, view }: Pick<Props, 'clock' | 'view'>) {
  const time = useStore(clock, (state) => state.time);
  if (time < view.start || time > view.end) return null;
  const left = `${((time - view.start) / (view.end - view.start)) * 100}%`;
  return <span className={styles.playhead} style={{ left }} aria-hidden="true" />;
}

/** El clip sobre la onda de audio, con sus dos bordes para arrastrar. */
export function Timeline({
  clock,
  audio,
  words,
  view,
  range,
  duration,
  onSeek,
  onDragEdge,
  onStepEdge,
}: Props) {
  const t = useT();
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef<{ edge: Edge | null; gesture: string } | null>(null);
  const drags = useRef(0);

  const { region } = audio;
  const path = useMemo(() => {
    if (region) return waveformPath(peaks(region, view, COLUMNS));
    // Sin audio: un bloque por palabra, para ver al menos dónde se habla y dónde hay pausas.
    const toColumn = (time: number) =>
      (((time - view.start) / (view.end - view.start)) * COLUMNS).toFixed(1);
    return wordsInRange(words, view.start, view.end)
      .map(
        (word) => `M${toColumn(word.start)},32H${toColumn(word.end)}V68H${toColumn(word.start)}Z`,
      )
      .join('');
  }, [region, view, words]);

  const length = view.end - view.start;
  const place = (time: number) =>
    `${Math.min(100, Math.max(0, ((time - view.start) / length) * 100))}%`;

  function timeAt(clientX: number): number {
    const box = track.current?.getBoundingClientRect();
    if (!box || box.width === 0) return view.start;
    const fraction = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    return view.start + fraction * length;
  }

  function begin(event: PointerEvent<HTMLElement>, edge: Edge | null) {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drags.current += 1;
    dragging.current = { edge, gesture: `drag-edge-${drags.current}` };
    if (edge === null) onSeek(timeAt(event.clientX));
  }
  function move(event: PointerEvent<HTMLElement>) {
    const current = dragging.current;
    if (!current) return;
    event.stopPropagation();
    const time = timeAt(event.clientX);
    if (current.edge === null) onSeek(time);
    else onDragEdge(current.edge, time, current.gesture);
  }
  const finish = () => {
    dragging.current = null;
  };

  function handleKey(event: KeyboardEvent, edge: Edge) {
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowDown';
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowUp';
    if (!back && !forward) return;
    event.preventDefault();
    onStepEdge(edge, forward ? 1 : -1, event.shiftKey);
  }

  const handle = (edge: Edge) => (
    <div
      className={styles.handle}
      data-edge={edge}
      style={{ left: place(range[edge]) }}
      role="slider"
      tabIndex={0}
      aria-label={t(`editor.trim.${edge}`)}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration * 1000) / 1000}
      aria-valuenow={range[edge]}
      aria-valuetext={formatPreciseTime(range[edge])}
      onPointerDown={(event) => begin(event, edge)}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={finish}
      onKeyDown={(event) => handleKey(event, edge)}
    />
  );

  const selection: CSSProperties = {
    left: place(range.start),
    right: `calc(100% - ${place(range.end)})`,
  };

  return (
    <div className={styles.timeline} role="group" aria-label={t('editor.timeline.label')}>
      <div
        ref={track}
        className={styles.track}
        role="group"
        aria-label={t('editor.timeline.scrub')}
        onPointerDown={(event) => begin(event, null)}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
      >
        <svg
          className={styles.wave}
          viewBox={`0 0 ${COLUMNS} 100`}
          preserveAspectRatio="none"
          aria-hidden="true"
          data-audio={region ? 'true' : undefined}
        >
          <path d={path} />
        </svg>
        <span className={styles.outside} style={{ left: 0, width: place(range.start) }} />
        <span className={styles.outside} style={{ left: place(range.end), right: 0 }} />
        <span className={styles.selection} style={selection} />
        <Playhead clock={clock} view={view} />
        {handle('start')}
        {handle('end')}
      </div>
      <div className={`mono ${styles.scale}`} aria-hidden="true">
        <span>{formatTimecode(view.start)}</span>
        <span>{formatTimecode((view.start + view.end) / 2)}</span>
        <span>{formatTimecode(view.end)}</span>
      </div>
      {audio.status !== 'ready' ? (
        <p className="field-hint" role="status">
          {t(`editor.timeline.${audio.status}`)}
        </p>
      ) : null}
    </div>
  );
}
