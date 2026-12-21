import { useCallback } from 'react';
import { Link, useParams } from 'react-router';
import { formatBytes, formatDuration } from '@/core/format';
import { useLocale, useT } from '@/i18n/use-t';
import { getProject } from '@/storage/db';
import { useAsync } from '@/ui/lib/use-async';
import { usePageTitle } from '@/ui/lib/use-page-title';
import styles from './App.module.css';

// TODO(fase 3): aquí va la pantalla de ideas (lista, filtros, reproductor con marcadores).
// TODO(fase 3): reabrir el video con `getHandle(id)` + `resolveHandle()` (storage/file-handles.ts), desde un
// clic. Si da `denied`, `missing` o `unsupported`, pedir que elija el archivo otra vez. Un proyecto que solo
// tiene transcripción (`source.kind === 'transcript'`) necesita un estado "sin video" en el reproductor.
// Por ahora muestra los datos del proyecto y avisa con honestidad de que el análisis aún no existe.
export function Component() {
  const t = useT();
  const locale = useLocale();
  const { id = '' } = useParams();
  usePageTitle('pages.project');

  const load = useCallback(() => getProject(id), [id]);
  const { data: project, error, loading } = useAsync(load);

  if (error) {
    return (
      <p className={`${styles.bar} ${styles.barError}`} role="alert">
        {t('common.loadError')}
      </p>
    );
  }
  if (loading && !project) return <p role="status">{t('common.loading')}</p>;

  if (!project) {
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

  const created = new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(
    new Date(project.createdAt),
  );
  return (
    <div className={styles.stack}>
      <div className={styles.headText}>
        <h1 className={styles.title}>{project.name}</h1>
      </div>

      <dl className={`${styles.detail} ${styles.narrow}`}>
        <dt>{t('projectView.file')}</dt>
        <dd>
          {t(`projects.kind.${project.source.kind}`)} ·{' '}
          <span className="mono">{project.source.fileName}</span> (
          {formatBytes(project.source.size)})
        </dd>
        {project.source.duration > 0 ? (
          <>
            <dt>{t('projectView.duration')}</dt>
            <dd>{formatDuration(project.source.duration)}</dd>
          </>
        ) : null}
        <dt>{t('projectView.created')}</dt>
        <dd>{created}</dd>
        <dt>{t('projectView.stage')}</dt>
        <dd>{t(`projects.stage.${project.stage}`)}</dd>
      </dl>

      <section className={`${styles.section} ${styles.narrow}`} aria-labelledby="soon-title">
        <h2 id="soon-title" className={styles.sectionTitle}>
          {t('projectView.soonTitle')}
        </h2>
        <p className="muted">{t('projectView.soonText')}</p>
        <div>
          <Link className="btn btn-secondary" to="/app">
            {t('projectView.back')}
          </Link>
        </div>
      </section>
    </div>
  );
}
