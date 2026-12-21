import { useCallback, useEffect, useRef, useState } from 'react';
import type { Project } from '@/core/types';
import { getHandle } from '@/storage/db';
import { resolveHandle, type FileHandleLike } from '@/storage/file-handles';

/** Dónde está el video de un proyecto y qué hace falta para reproducirlo. */
export type VideoSource =
  /** El proyecto no tiene video (solo transcripción). */
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'ready'; url: string; fileName: string; file: File }
  /** El archivo enlazado existe, pero el navegador necesita un clic para dar permiso. */
  | { status: 'needsPermission' }
  | { status: 'denied' }
  | { status: 'missing' }
  /** No hay archivo enlazado (el navegador no lo permite): hay que elegirlo otra vez. */
  | { status: 'unsupported' };

type Tracked = { projectId: string; source: VideoSource };

/**
 * Archivos elegidos a mano en esta pestaña, por proyecto. Donde el navegador no guarda la ubicación, evita pedir el
 * mismo video otra vez al pasar de las ideas al editor. Solo en memoria: al recargar la página se olvida.
 */
const pickedFiles = new Map<string, File>();

/**
 * Reabre el video del proyecto a partir del archivo enlazado (File System Access), SIN pedir permiso al cargar
 * la página (hace falta un clic). Si no se puede, deja el motivo para que la pantalla pida reconectar o elegir
 * el archivo. El video nunca sale del navegador: solo se crea una URL local (blob) para el elemento <video>.
 */
export function useVideoSource(project: Project | undefined): {
  source: VideoSource;
  reconnect: () => Promise<void>;
  pickFile: (file: File) => void;
} {
  const projectId = project?.id;
  const kind = project?.source.kind;
  const [tracked, setTracked] = useState<Tracked | null>(null);
  const urlRef = useRef<string | null>(null);

  const publish = useCallback((id: string, next: VideoSource) => {
    setTracked({ projectId: id, source: next });
  }, []);

  const releaseUrl = useCallback(() => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
  }, []);

  const openFile = useCallback(
    (id: string, file: File) => {
      releaseUrl();
      urlRef.current = URL.createObjectURL(file);
      publish(id, { status: 'ready', url: urlRef.current, fileName: file.name, file });
    },
    [publish, releaseUrl],
  );

  useEffect(() => {
    if (!projectId || kind === 'transcript') return;
    let cancelled = false;
    void (async () => {
      const handle = (await getHandle(projectId)) as FileHandleLike | undefined;
      const resolved = await resolveHandle(handle, { interactive: false });
      if (cancelled) return;
      const picked = pickedFiles.get(projectId);
      if (resolved.status === 'ok') openFile(projectId, resolved.file);
      else if (picked) openFile(projectId, picked);
      else publish(projectId, { status: resolved.status });
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, kind, openFile, publish]);

  useEffect(() => releaseUrl, [releaseUrl]);

  const reconnect = useCallback(async () => {
    if (!projectId) return;
    const handle = (await getHandle(projectId)) as FileHandleLike | undefined;
    const resolved = await resolveHandle(handle, { interactive: true });
    if (resolved.status === 'ok') openFile(projectId, resolved.file);
    else
      publish(projectId, {
        status: resolved.status === 'needsPermission' ? 'denied' : resolved.status,
      });
  }, [projectId, openFile, publish]);

  const pickFile = useCallback(
    (file: File) => {
      if (!projectId) return;
      pickedFiles.set(projectId, file);
      openFile(projectId, file);
    },
    [projectId, openFile],
  );

  if (kind === 'transcript') return { source: { status: 'none' }, reconnect, pickFile };
  const source =
    tracked && tracked.projectId === projectId ? tracked.source : { status: 'loading' as const };
  return { source, reconnect, pickFile };
}
