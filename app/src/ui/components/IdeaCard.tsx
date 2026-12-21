import { memo, useMemo } from 'react';
import { Link } from 'react-router';
import { clipRange, isTrimmed } from '@/core/clip';
import { formatDuration, formatTimecode } from '@/core/format';
import { isDiscarded, isFavorite, isSelected } from '@/core/idea-actions';
import {
  excerptFor,
  highlightParts,
  keywordsFor,
  queryTokens,
  sameText,
  wordsInRange,
} from '@/core/idea-filters';
import type { Lang } from '@/core/language';
import type { FlatWord } from '@/core/sentences';
import type { Idea } from '@/core/types';
import { useT } from '@/i18n/use-t';
import { reasonLabel, tagLabel } from '@/ui/lib/idea-labels';
import styles from '@/ui/pages/Ideas.module.css';
import {
  CopyIcon,
  DownloadIcon,
  PencilIcon,
  PlayIcon,
  ScissorsIcon,
  StarIcon,
  TrashIcon,
  UndoIcon,
} from './icons';
import { ScoreRing } from './ScoreRing';

type Props = {
  idea: Idea;
  best: boolean;
  active: boolean;
  /** Palabras de toda la transcripción, su idioma y cuántas veces aparece cada palabra (para resaltar claves). */
  words: readonly FlatWord[];
  lang: Lang;
  corpus: ReadonlyMap<string, number>;
  /** Búsqueda activa: el extracto se centra en la primera coincidencia y la resalta. */
  query: string;
  onActivate: (idea: Idea) => void;
  onPreview: (idea: Idea) => void;
  onFavorite: (idea: Idea) => void;
  onSelect: (idea: Idea) => void;
  onDiscard: (idea: Idea) => void;
  onRename: (idea: Idea) => void;
  onDuplicate: (idea: Idea) => void;
};

/**
 * Una idea de Short. Muestra lo necesario para decidir sin abrir nada: de dónde a dónde, cuánto dura, su
 * puntaje y por qué lo tiene, y el texto con las palabras clave resaltadas.
 */
export const IdeaCard = memo(function IdeaCard({
  idea,
  best,
  active,
  words,
  lang,
  corpus,
  query,
  onActivate,
  onPreview,
  onFavorite,
  onSelect,
  onDiscard,
  onRename,
  onDuplicate,
}: Props) {
  const t = useT();
  const { start, end } = clipRange(idea);
  // Depende solo de los números del tramo, no del objeto `idea`: marcar una favorita no recalcula el extracto.
  const excerpt = useMemo(() => {
    const text = wordsInRange(words, start, end)
      .map((word) => word.text)
      .join(' ');
    const tokens = queryTokens(query);
    return highlightParts(excerptFor(text, tokens), keywordsFor(text, lang, corpus), tokens);
  }, [words, lang, corpus, start, end, query]);
  // El gancho (primera frase) se muestra aparte solo cuando el título ya no lo repite: tras renombrar la idea,
  // o cuando el título quedó recortado. Con una IA (Fase 7) los títulos y ganchos serán distintos.
  // Si la persona movió el recorte, el gancho original puede ya no ser la primera frase: no se muestra.
  const trimmed = isTrimmed(idea);
  const showHook = !trimmed && idea.hook.trim() !== '' && !sameText(idea.title, idea.hook);
  const favorite = isFavorite(idea);
  const selected = isSelected(idea);
  const discarded = isDiscarded(idea);
  // Los nombres accesibles de los botones incluyen el de la idea y contienen el texto visible.
  const label = (action: string) => `${action}: ${idea.title}`;

  return (
    <li
      id={`idea-${idea.id}`}
      className={`card ${styles.idea}`}
      data-active={active ? 'true' : undefined}
      data-status={idea.status}
    >
      <div className={styles.ideaHead}>
        <ScoreRing score={idea.score} best={best} />
        <div className={styles.ideaHeading}>
          <h3 className={styles.ideaTitle}>
            <button
              type="button"
              className={styles.titleButton}
              aria-current={active ? 'true' : undefined}
              onClick={() => onActivate(idea)}
            >
              {idea.title}
            </button>
          </h3>
          <p className={styles.ideaMeta}>
            <span className="sr-only">
              {t('ideas.range', { start: formatTimecode(start), end: formatTimecode(end) })}
            </span>
            <span className="mono" aria-hidden="true">
              {formatTimecode(start)} → {formatTimecode(end)}
            </span>
            <span className="chip">{formatDuration(end - start)}</span>
            {best ? <span className={`chip ${styles.bestChip}`}>{t('ideas.best')}</span> : null}
            {selected ? <span className="chip">{t('ideas.badge.selected')}</span> : null}
            {discarded ? <span className="chip">{t('ideas.badge.discarded')}</span> : null}
          </p>
        </div>
      </div>

      {showHook ? (
        <p className={styles.hook}>
          <span className={styles.smallLabel}>{t('ideas.hookLabel')}</span> <q>{idea.hook}</q>
        </p>
      ) : null}

      <p className={styles.excerpt}>
        {excerpt.map((part, index) =>
          part.mark ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>,
        )}
      </p>

      {idea.why.length > 0 ? (
        <div>
          <p className={styles.smallLabel}>{t('ideas.why')}</p>
          <ul className={styles.why}>
            {idea.why.map((reason) => (
              <li key={reason}>{reasonLabel(t, reason)}</li>
            ))}
          </ul>
          {trimmed ? (
            <p className="field-hint">{t('ideas.trimmedScore', { score: idea.score })}</p>
          ) : null}
        </div>
      ) : null}

      {idea.tags.length > 0 ? (
        <ul className={styles.tags} aria-label={t('ideas.tagsLabel')}>
          {idea.tags.map((tag) => (
            <li key={tag} className="chip">
              {tagLabel(t, tag)}
            </li>
          ))}
        </ul>
      ) : null}

      <div className={styles.actions}>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          aria-label={label(t('ideas.preview'))}
          onClick={() => onPreview(idea)}
        >
          <PlayIcon size={16} /> {t('ideas.preview')}
        </button>
        <Link
          className="btn btn-secondary btn-sm"
          to={`/app/p/${idea.projectId}/idea/${idea.id}`}
          aria-label={label(t('ideas.edit'))}
        >
          <ScissorsIcon size={16} /> {t('ideas.edit')}
        </Link>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          aria-pressed={favorite}
          aria-label={label(t('ideas.favorite'))}
          onClick={() => onFavorite(idea)}
        >
          <StarIcon size={16} filled={favorite} /> {t('ideas.favorite')}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          aria-pressed={selected}
          aria-label={label(t('ideas.select'))}
          onClick={() => onSelect(idea)}
        >
          <DownloadIcon size={16} /> {t('ideas.select')}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          aria-label={label(t('ideas.rename'))}
          onClick={() => onRename(idea)}
        >
          <PencilIcon size={16} /> {t('ideas.rename')}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          aria-label={label(t('ideas.duplicate'))}
          onClick={() => onDuplicate(idea)}
        >
          <CopyIcon size={16} /> {t('ideas.duplicate')}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${discarded ? 'btn-secondary' : 'btn-secondary btn-danger-outline'}`}
          aria-label={label(discarded ? t('ideas.restore') : t('ideas.discard'))}
          onClick={() => onDiscard(idea)}
        >
          {discarded ? <UndoIcon size={16} /> : <TrashIcon size={16} />}{' '}
          {discarded ? t('ideas.restore') : t('ideas.discard')}
        </button>
      </div>
    </li>
  );
});
