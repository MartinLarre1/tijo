import { useState } from 'react';
import type { CaptionBlock } from '@/core/captions';
import { FONT_SIZE, withCaptionStyle } from '@/core/clip';
import { formatTimecode } from '@/core/format';
import { CAPTION_STYLES, type ClipEdits } from '@/core/types';
import { useT } from '@/i18n/use-t';
import { UndoIcon } from '@/ui/components/icons';
import styles from './Editor.module.css';
import { Segmented } from './Segmented';

type Props = {
  edits: ClipEdits;
  blocks: readonly CaptionBlock[];
  /** `gesture` agrupa los cambios seguidos de un mismo control en un solo paso de deshacer. */
  onChange: (edits: ClipEdits, gesture?: string) => void;
  onEditText: (block: CaptionBlock, text: string) => void;
  onSeek: (time: number) => void;
};

/** Un subtítulo editable. El cambio se aplica al salir del campo o con Enter; Escape lo deja como estaba. */
function CaptionRow({
  block,
  onEditText,
  onSeek,
}: { block: CaptionBlock } & Pick<Props, 'onEditText' | 'onSeek'>) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const time = formatTimecode(block.start);

  function apply() {
    if (draft !== null && draft.trim() !== block.text) onEditText(block, draft);
    setDraft(null);
  }

  return (
    <li className={styles.captionRow}>
      <button
        type="button"
        className={`mono ${styles.timeButton}`}
        aria-label={t('editor.captions.goTo', { time })}
        onClick={() => onSeek(block.start)}
      >
        {time}
      </button>
      <input
        className="field"
        aria-label={t('editor.captions.textAt', { time })}
        value={draft ?? block.text}
        maxLength={300}
        placeholder={t('editor.captions.removed')}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={apply}
        onKeyDown={(event) => {
          if (event.key === 'Enter') apply();
          else if (event.key === 'Escape') setDraft(null);
        }}
      />
      {block.text !== block.original ? (
        <button
          type="button"
          className="icon-btn"
          aria-label={t('editor.captions.restore', { time })}
          title={t('editor.captions.restore', { time })}
          onClick={() => onEditText(block, block.original)}
        >
          <UndoIcon size={16} />
        </button>
      ) : null}
    </li>
  );
}

export function CaptionPanel({ edits, blocks, onChange, onEditText, onSeek }: Props) {
  const t = useT();
  const { captions } = edits;
  const set = (patch: Partial<ClipEdits['captions']>, gesture?: string) =>
    onChange({ ...edits, captions: { ...captions, ...patch } }, gesture);

  return (
    <div className={styles.stack}>
      <div className={styles.controls}>
        <Segmented
          label={t('editor.captions.style')}
          value={captions.style}
          options={CAPTION_STYLES.map((style) => ({
            value: style,
            label: t(`editor.captions.styles.${style}`),
          }))}
          onChange={(style) => onChange(withCaptionStyle(edits, style))}
        />
        <Segmented
          label={t('editor.captions.lines')}
          value={captions.lines}
          options={([1, 2, 3] as const).map((lines) => ({ value: lines, label: String(lines) }))}
          onChange={(lines) => set({ lines })}
        />
        <div className={styles.control}>
          <label className="field-label" htmlFor="caption-size">
            {t('editor.captions.size')}
          </label>
          <input
            id="caption-size"
            type="range"
            min={FONT_SIZE.min}
            max={FONT_SIZE.max}
            step={2}
            value={captions.fontSize}
            onChange={(event) => set({ fontSize: Number(event.target.value) }, 'fontSize')}
          />
        </div>
        <div className={styles.control}>
          <label className="field-label" htmlFor="caption-position">
            {t('editor.captions.position')}
          </label>
          <input
            id="caption-position"
            type="range"
            min={0}
            max={100}
            value={Math.round(captions.position * 100)}
            aria-valuetext={t('editor.captions.positionValue', {
              n: Math.round(captions.position * 100),
            })}
            onChange={(event) => set({ position: Number(event.target.value) / 100 }, 'position')}
          />
        </div>
      </div>
      {blocks.length > 0 ? (
        <>
          <p className="field-hint">{t('editor.captions.hint')}</p>
          <ol className={styles.captionList} aria-label={t('editor.captions.list')}>
            {blocks.map((block) => (
              <CaptionRow key={block.first} block={block} onEditText={onEditText} onSeek={onSeek} />
            ))}
          </ol>
        </>
      ) : (
        <p className="muted">{t('editor.captions.none')}</p>
      )}
    </div>
  );
}
