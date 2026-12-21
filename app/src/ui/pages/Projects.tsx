import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router';
import { formatBytes, slugify } from '@/core/format';
import { parseProjectFile, type ProjectFileError } from '@/core/project-file';
import type { Project } from '@/core/types';
import { useT, type TFunction } from '@/i18n/use-t';
import { getLimits } from '@/plans/limits';
import {
  LimitError,
  countIdeasByProject,
  deleteProject,
  duplicateProject,
  exportProject,
  getStorageEstimate,
  importProjectFile,
  listProjects,
  renameProject,
} from '@/storage/db';
import { ConfirmDialog, PromptDialog } from '@/ui/components/Dialog';
import { ProjectCard } from '@/ui/components/ProjectCard';
import { downloadBlob } from '@/ui/lib/download';
import { useAsync } from '@/ui/lib/use-async';
import { usePageTitle } from '@/ui/lib/use-page-title';
import styles from './App.module.css';

const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

type Notice = { kind: 'ok' | 'error'; text: string };

function importErrorText(error: ProjectFileError, t: TFunction): string {
  switch (error.code) {
    case 'notAProjectFile':
      return t('projects.error.notAProjectFile');
    case 'newerVersion':
      return t('projects.error.newerVersion', { version: error.fileVersion });
    case 'invalid':
      return t('projects.error.invalid', { details: error.issues.join('; ') });
  }
}

function failureText(error: unknown, t: TFunction): string {
  if (error instanceof LimitError) return t('projects.error.limit', { max: error.max });
  return t('projects.error.generic', {
    details: error instanceof Error ? error.message : String(error),
  });
}

export function Component() {
  const t = useT();
  usePageTitle('pages.projects');
  const { maxProjects } = getLimits();

  const load = useCallback(async () => {
    const [projects, counts, estimate] = await Promise.all([
      listProjects(),
      countIdeasByProject(),
      getStorageEstimate(),
    ]);
    return { projects, counts, estimate };
  }, []);
  const { data, error, loading, reload } = useAsync(load);

  const [renaming, setRenaming] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState<Project | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const importInput = useRef<HTMLInputElement>(null);

  /** Ejecuta una acción, muestra el resultado y recarga la lista. */
  async function run(action: () => Promise<string>) {
    try {
      setNotice({ kind: 'ok', text: await action() });
    } catch (failure) {
      setNotice({ kind: 'error', text: failureText(failure, t) });
    }
    reload();
  }

  async function onExport(project: Project) {
    await run(async () => {
      const file = await exportProject(project.id, __APP_VERSION__);
      const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
      downloadBlob(blob, `${slugify(project.name)}.tijo.json`);
      return t('projects.done.exported');
    });
  }

  async function onImport(file: File) {
    if (file.size > MAX_IMPORT_BYTES) {
      setNotice({ kind: 'error', text: t('projects.error.tooBig') });
      return;
    }
    let json: unknown;
    try {
      json = JSON.parse(await file.text());
    } catch {
      setNotice({ kind: 'error', text: t('projects.error.notJson') });
      return;
    }
    const parsed = parseProjectFile(json);
    if (!parsed.ok) {
      setNotice({ kind: 'error', text: importErrorText(parsed.error, t) });
      return;
    }
    await run(async () => {
      const project = await importProjectFile(parsed.file);
      return t('projects.done.imported', { name: project.name });
    });
  }

  const projects = data?.projects ?? [];

  return (
    <div className={styles.stack}>
      <div className={styles.head}>
        <div className={styles.headText}>
          <h1 className={styles.title}>{t('projects.title')}</h1>
          <p className="lead">{t('projects.intro')}</p>
        </div>
        <div className={styles.toolbar}>
          <Link className="btn btn-primary" to="/app/nuevo">
            {t('projects.new')}
          </Link>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => importInput.current?.click()}
          >
            {t('projects.import')}
          </button>
          <input
            ref={importInput}
            hidden
            type="file"
            accept=".json,application/json"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void onImport(file);
              event.target.value = '';
            }}
          />
        </div>
      </div>

      {notice ? (
        <p
          className={`${styles.bar} ${notice.kind === 'ok' ? styles.barOk : styles.barError}`}
          role={notice.kind === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </p>
      ) : null}

      {error ? (
        <p className={`${styles.bar} ${styles.barError}`} role="alert">
          {t('common.loadError')}
        </p>
      ) : null}

      {loading && !data ? <p role="status">{t('common.loading')}</p> : null}

      {data && projects.length === 0 ? (
        <div className={styles.empty}>
          <h2 className={styles.sectionTitle}>{t('projects.emptyTitle')}</h2>
          <p className="muted">{t('projects.emptyText')}</p>
          <Link className="btn btn-primary" to="/app/nuevo">
            {t('projects.emptyCta')}
          </Link>
        </div>
      ) : null}

      {projects.length > 0 ? (
        <ul className={styles.list}>
          {projects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              ideaCount={data?.counts[project.id] ?? 0}
              onRename={setRenaming}
              onDuplicate={(p) =>
                void run(async () => {
                  await duplicateProject(p.id, `${p.name} ${t('projects.copySuffix')}`);
                  return t('projects.done.duplicated');
                })
              }
              onExport={(p) => void onExport(p)}
              onDelete={setDeleting}
            />
          ))}
        </ul>
      ) : null}

      {data ? (
        <div className={styles.meta}>
          <span>{t('projects.count', { n: projects.length, max: maxProjects })}</span>
          {data.estimate ? (
            <span>
              {t('projects.storage', {
                used: formatBytes(data.estimate.usage),
                total: formatBytes(data.estimate.quota),
              })}
            </span>
          ) : null}
        </div>
      ) : null}

      <PromptDialog
        open={renaming !== null}
        title={t('projects.renameDialog.title')}
        label={t('projects.renameDialog.label')}
        initialValue={renaming?.name ?? ''}
        confirmLabel={t('projects.renameDialog.confirm')}
        onCancel={() => setRenaming(null)}
        onSubmit={(name) => {
          const target = renaming;
          setRenaming(null);
          if (!target) return;
          void run(async () => {
            await renameProject(target.id, name);
            return t('projects.done.renamed');
          });
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        danger
        title={t('projects.deleteDialog.title')}
        message={t('projects.deleteDialog.text', { name: deleting?.name ?? '' })}
        confirmLabel={t('projects.deleteDialog.confirm')}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          const target = deleting;
          setDeleting(null);
          if (!target) return;
          void run(async () => {
            await deleteProject(target.id);
            return t('projects.done.deleted');
          });
        }}
      />
    </div>
  );
}
