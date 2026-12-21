import { Link } from 'react-router';
import { formatDuration } from '@/core/format';
import type { Project } from '@/core/types';
import { useLocale, useT } from '@/i18n/use-t';
import styles from '@/ui/pages/App.module.css';

type Props = {
  project: Project;
  ideaCount: number;
  onRename: (project: Project) => void;
  onDuplicate: (project: Project) => void;
  onExport: (project: Project) => void;
  onDelete: (project: Project) => void;
};

export function ProjectCard({
  project,
  ideaCount,
  onRename,
  onDuplicate,
  onExport,
  onDelete,
}: Props) {
  const t = useT();
  const locale = useLocale();
  const created = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
    new Date(project.createdAt),
  );
  const ideas =
    ideaCount === 0
      ? t('projects.ideasNone')
      : ideaCount === 1
        ? t('projects.ideasOne')
        : t('projects.ideasMany', { n: ideaCount });

  // Los nombres accesibles de los botones incluyen el del proyecto: "Renombrar: Podcast" (y contienen el texto visible).
  const label = (action: string) => `${action}: ${project.name}`;

  return (
    <li className={`card ${styles.projectCard}`}>
      <div className={styles.projectHead}>
        <h2 className={styles.projectName}>
          <Link to={`/app/p/${project.id}`}>{project.name}</Link>
        </h2>
        <span className={styles.stage}>{t(`projects.stage.${project.stage}`)}</span>
      </div>
      <p className="muted">
        {t(`projects.kind.${project.source.kind}`)} ·{' '}
        <span className="mono">{project.source.fileName}</span>
      </p>
      <ul className={styles.facts}>
        {project.source.duration > 0 ? <li>{formatDuration(project.source.duration)}</li> : null}
        <li>{t('projects.created', { date: created })}</li>
        <li>{ideas}</li>
      </ul>
      <div className={styles.projectActions}>
        <Link
          className="btn btn-primary btn-sm"
          to={`/app/p/${project.id}`}
          aria-label={label(t('projects.open'))}
        >
          {t('projects.open')}
        </Link>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          aria-label={label(t('projects.rename'))}
          onClick={() => onRename(project)}
        >
          {t('projects.rename')}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          aria-label={label(t('projects.duplicate'))}
          onClick={() => onDuplicate(project)}
        >
          {t('projects.duplicate')}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          aria-label={label(t('projects.export'))}
          onClick={() => onExport(project)}
        >
          {t('projects.export')}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm btn-danger-outline"
          aria-label={label(t('projects.delete'))}
          onClick={() => onDelete(project)}
        >
          {t('projects.delete')}
        </button>
      </div>
    </li>
  );
}
