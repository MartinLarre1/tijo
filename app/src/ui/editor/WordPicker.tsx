import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useStore } from 'zustand/react';
import { wordIndexAt } from '@/core/clip';
import type { FlatWord } from '@/core/sentences';
import { useT } from '@/i18n/use-t';
import { ScissorsIcon } from '@/ui/components/icons';
import type { EditorClock } from './clock';
import styles from './Editor.module.css';

type Props = {
  words: readonly FlatWord[];
  /** Primera y última palabra del clip. */
  clip: { first: number; last: number };
  clock: EditorClock;
  onSeek: (time: number) => void;
  /** Recorta por palabras. Sin `first` o sin `last`, ese borde no se mueve. */
  onTrim: (trim: { first?: number; last?: number }) => void;
  onSplit: (wordIndex: number) => void;
};

/** Cuántas palabras se ven antes y después del clip, y cuántas más añade cada clic en "Ver más". */
const CONTEXT_WORDS = 40;
const MORE_WORDS = 120;
const ROW_JUMP = 10;

/** La transcripción palabra por palabra: elegir texto es recortar el clip. */
export function WordPicker({ words, clip, clock, onSeek, onTrim, onSplit }: Props) {
  const t = useT();
  const list = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<{ anchor: number; focus: number } | null>(null);
  // La ventana de palabras solo crece: al recortar, lo que se acaba de quitar sigue a la vista.
  const [initial] = useState(clip);
  const [extra, setExtra] = useState({ before: CONTEXT_WORDS, after: CONTEXT_WORDS });
  const from = Math.max(0, Math.min(initial.first, clip.first) - extra.before);
  const to = Math.min(words.length - 1, Math.max(initial.last, clip.last) + extra.after);

  const now = useStore(clock, (state) => wordIndexAt(words, state.time));
  const playing = useStore(clock, (state) => state.playing);

  // Al abrir y mientras se reproduce, la palabra actual se mantiene a la vista (sin mover la página).
  const follow = playing ? now : initial.first;
  useEffect(() => {
    const box = list.current;
    const word = box?.querySelector<HTMLElement>(`[data-index="${follow}"]`);
    if (!box || !word) return;
    const top = word.offsetTop;
    if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - 48) {
      box.scrollTop = Math.max(0, top - 48);
    }
  }, [follow]);

  const selected = selection && {
    first: Math.min(selection.anchor, selection.focus),
    last: Math.max(selection.anchor, selection.focus),
  };
  const focusable = Math.min(to, Math.max(from, selection?.focus ?? clip.first));

  function pick(index: number, extend: boolean) {
    setSelection({ anchor: extend ? (selection?.anchor ?? index) : index, focus: index });
    onSeek(words[index]?.start ?? 0);
  }

  const indexOf = (target: EventTarget): number | null => {
    const word = target instanceof Element ? target.closest('[data-index]') : null;
    return word ? Number(word.getAttribute('data-index')) : null;
  };
  function handleDown(event: PointerEvent) {
    const index = indexOf(event.target);
    if (index !== null && event.button === 0) pick(index, event.shiftKey);
  }
  function handleOver(event: PointerEvent) {
    const index = indexOf(event.target);
    if (index === null || event.pointerType !== 'mouse' || event.buttons !== 1) return;
    setSelection((current) => (current ? { ...current, focus: index } : current));
  }
  function handleKey(event: KeyboardEvent) {
    const steps: Record<string, number> = {
      ArrowLeft: focusable - 1,
      ArrowRight: focusable + 1,
      ArrowUp: focusable - ROW_JUMP,
      ArrowDown: focusable + ROW_JUMP,
      Home: clip.first,
      End: clip.last,
    };
    const target = steps[event.key];
    if (target === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    const next = Math.min(to, Math.max(from, target));
    pick(next, event.shiftKey);
    list.current?.querySelector<HTMLElement>(`[data-index="${next}"]`)?.focus();
  }

  const group = (label: string, first: number, last: number, inClip: boolean) =>
    last < first ? null : (
      <div role="group" aria-label={label} className={styles.words} data-in-clip={inClip}>
        {words.slice(first, last + 1).map((word, offset) => {
          const index = first + offset;
          const isSelected = selected !== null && index >= selected.first && index <= selected.last;
          return (
            <span
              key={index}
              role="option"
              aria-selected={isSelected}
              aria-current={index === now ? 'true' : undefined}
              tabIndex={index === focusable ? 0 : -1}
              data-index={index}
              className={styles.word}
            >
              {word.text}
            </span>
          );
        })}
      </div>
    );

  return (
    <div className={styles.picker}>
      <p className="field-hint">{t('editor.words.hint')}</p>
      {from > 0 ? (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setExtra((value) => ({ ...value, before: value.before + MORE_WORDS }))}
        >
          {t('editor.words.moreBefore')}
        </button>
      ) : null}
      <div
        ref={list}
        className={styles.wordList}
        role="listbox"
        aria-label={t('editor.words.label')}
        aria-multiselectable="true"
        tabIndex={-1}
        onPointerDown={handleDown}
        onPointerOver={handleOver}
        onKeyDown={handleKey}
      >
        {group(t('editor.words.before'), from, Math.min(to, clip.first - 1), false)}
        {group(t('editor.words.inside'), clip.first, clip.last, true)}
        {group(t('editor.words.after'), Math.max(from, clip.last + 1), to, false)}
      </div>
      {to < words.length - 1 ? (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setExtra((value) => ({ ...value, after: value.after + MORE_WORDS }))}
        >
          {t('editor.words.moreAfter')}
        </button>
      ) : null}
      <div className={styles.row}>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!selected}
          onClick={() => selected && onTrim({ first: selected.first })}
        >
          {t('editor.words.startHere')}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!selected}
          onClick={() => selected && onTrim({ last: selected.last })}
        >
          {t('editor.words.endHere')}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!selected || selected.first === selected.last}
          onClick={() => selected && onTrim(selected)}
        >
          {t('editor.words.trimToSelection')}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!selected || selected.first <= clip.first || selected.first > clip.last}
          onClick={() => selected && onSplit(selected.first)}
        >
          <ScissorsIcon size={16} /> {t('editor.words.split')}
        </button>
      </div>
    </div>
  );
}
