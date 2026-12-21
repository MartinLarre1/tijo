// Almacenamiento local en IndexedDB (vía `idb`). Todo lo que Tijo guarda vive aquí, en el navegador de
// la persona: proyectos, transcripciones, ideas, audio extraído, archivos enlazados y ajustes.
// Nada sale a ningún servidor.

import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { IdeaPatch } from '@/core/idea-actions';
import { newId } from '@/core/id';
import type { EnergyTrack } from '@/core/audio-energy';
import type { TimedWord } from '@/core/transcript-merge';
import {
  buildProjectFile,
  prepareImport,
  type PreparedImport,
  type TijoProjectFile,
} from '@/core/project-file';
import { normalizeSettings, type Settings } from '@/core/settings';
import {
  PROJECT_SCHEMA_VERSION,
  type Idea,
  type NewProjectInput,
  type Project,
  type RawTranscript,
  type StoredTranscript,
  type Transcript,
} from '@/core/types';
import { getLimits } from '@/plans/limits';

export const DB_NAME = 'tijo';
/** Versión de la estructura de IndexedDB (almacenes e índices). Se sube al cambiar esa estructura. */
export const DB_VERSION = 2;

/**
 * Audio extraído de un video (Fase 4): lo necesario para REANUDAR (qué bloques están listos) y la curva de
 * energía para el puntaje. El audio en sí va por bloques en `audioBlocks`.
 */
export type StoredAudio = {
  projectId: string;
  /** Con qué archivo se extrajo: si al reanudar la persona elige otro, se descarta y se empieza de nuevo. */
  fileName: string;
  fileSize: number;
  duration: number;
  sampleRate: number;
  blockSeconds: number;
  overlapSeconds: number;
  blockCount: number;
  /** Bloques ya extraídos y guardados, de 0 a `blockCount`. */
  blocksDone: number;
  energyStepSeconds: number;
  /** dBFS cada `energyStepSeconds`. Se va llenando bloque a bloque. */
  energy: Float32Array;
};

/** Un bloque de audio de 16 kHz mono en enteros de 16 bits (la mitad de espacio que en coma flotante). */
export type StoredAudioBlock = { projectId: string; index: number; pcm: Int16Array };

/** Lo transcrito de un bloque: solo las palabras de su núcleo, con tiempos del video. Permite reanudar. */
export type StoredAsrBlock = {
  projectId: string;
  index: number;
  /** Qué motor lo transcribió (`TranscriptionProvider.id`): si cambia el motor, los bloques viejos no se mezclan. */
  engine: string;
  /** Idioma con el que se transcribió (código). */
  language: string;
  coreStart: number;
  coreEnd: number;
  isLast: boolean;
  words: TimedWord[];
};

interface TijoDB extends DBSchema {
  projects: { key: string; value: Project; indexes: { 'by-updated': string } };
  transcripts: { key: string; value: StoredTranscript };
  ideas: { key: string; value: Idea; indexes: { 'by-project': string } };
  audio: { key: string; value: StoredAudio };
  audioBlocks: { key: [string, number]; value: StoredAudioBlock };
  asrBlocks: { key: [string, number]; value: StoredAsrBlock };
  /** Archivos enlazados (File System Access), por id de proyecto. */
  handles: { key: string; value: FileSystemFileHandle };
  settings: { key: string; value: unknown };
}

type Db = IDBPDatabase<TijoDB>;

// ---------- Errores ----------

/** Se alcanzó un límite del plan (hoy, el de la beta). */
export class LimitError extends Error {
  constructor(
    readonly limit: 'maxProjects' | 'maxIdeasPerProject',
    readonly max: number,
  ) {
    super(`Límite alcanzado: ${limit} (${max})`);
    this.name = 'LimitError';
  }
}

export class NotFoundError extends Error {
  constructor(readonly projectId: string) {
    super(`No existe el proyecto ${projectId}`);
    this.name = 'NotFoundError';
  }
}

// ---------- Conexión ----------

let connection: Promise<Db> | null = null;

export function getDb(): Promise<Db> {
  connection ??= openDB<TijoDB>(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion, _newVersion, transaction) {
      // Un bloque por versión, en orden. Para la versión 3: `if (oldVersion < 3) { ... }`.
      if (oldVersion < 1) {
        const projects = db.createObjectStore('projects', { keyPath: 'id' });
        projects.createIndex('by-updated', 'updatedAt');
        db.createObjectStore('transcripts', { keyPath: 'projectId' });
        const ideas = db.createObjectStore('ideas', { keyPath: 'id' });
        ideas.createIndex('by-project', 'projectId');
        db.createObjectStore('audio', { keyPath: 'projectId' });
        db.createObjectStore('handles');
        db.createObjectStore('settings');
      }
      if (oldVersion < 2) {
        // Fase 4: el audio se guarda por bloques y la transcripción también. El almacén `audio` de la Fase 2
        // guardaba un solo Blob y nunca se escribió en la práctica: se vacía para que no quede nada con la forma vieja.
        void transaction.objectStore('audio').clear();
        db.createObjectStore('audioBlocks', { keyPath: ['projectId', 'index'] });
        db.createObjectStore('asrBlocks', { keyPath: ['projectId', 'index'] });
      }
    },
    // Otra pestaña (o "Borrar todos los datos", o una versión nueva de la base) necesita esta conexión:
    // la cerramos para no bloquearla. La siguiente operación de esta pestaña abre una conexión nueva.
    blocking() {
      const closing = connection;
      connection = null;
      void closing?.then((db) => db.close());
    },
    terminated() {
      connection = null;
    },
  });
  return connection;
}

/** Cierra la conexión (la siguiente llamada la abre de nuevo). Lo usan las pruebas y "borrar todo". */
export async function closeDb(): Promise<void> {
  if (!connection) return;
  const db = await connection;
  connection = null;
  db.close();
}

// ---------- Proyectos ----------

const nowIso = () => new Date().toISOString();

/** Proyectos de más reciente a más antiguo (por última modificación). */
export async function listProjects(): Promise<Project[]> {
  const db = await getDb();
  return (await db.getAllFromIndex('projects', 'by-updated')).reverse();
}

export async function getProject(id: string): Promise<Project | undefined> {
  return (await getDb()).get('projects', id);
}

export type CreateProjectOptions = {
  /** Archivo enlazado (solo con File System Access). Permite reabrir el video sin volver a elegirlo. */
  handle?: FileSystemFileHandle;
  rawTranscript?: RawTranscript;
};

export async function createProject(
  input: NewProjectInput,
  options: CreateProjectOptions = {},
): Promise<Project> {
  const db = await getDb();
  const { maxProjects } = getLimits();
  const id = newId();
  const now = nowIso();
  const project: Project = {
    id,
    name: input.name.trim(),
    createdAt: now,
    updatedAt: now,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    source: { ...input.source, ...(options.handle ? { handleKey: id } : {}) },
    settings: input.settings,
    stage: 'created',
  };

  const tx = db.transaction(['projects', 'transcripts', 'handles'], 'readwrite');
  // El límite se comprueba dentro de la misma transacción, para que dos altas a la vez no lo superen.
  if ((await tx.objectStore('projects').count()) >= maxProjects) {
    throw new LimitError('maxProjects', maxProjects);
  }
  await tx.objectStore('projects').add(project);
  if (options.handle) await tx.objectStore('handles').put(options.handle, id);
  if (options.rawTranscript) {
    await tx.objectStore('transcripts').put({ projectId: id, raw: options.rawTranscript });
  }
  await tx.done;
  return project;
}

/** Cambia campos de un proyecto y actualiza su fecha de modificación. */
export async function updateProject(
  id: string,
  patch: Partial<Pick<Project, 'name' | 'stage' | 'source' | 'settings' | 'exportSettings'>>,
): Promise<Project> {
  const db = await getDb();
  const tx = db.transaction('projects', 'readwrite');
  const current = await tx.store.get(id);
  if (!current) throw new NotFoundError(id);
  const updated: Project = { ...current, ...patch, updatedAt: nowIso() };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

export async function renameProject(id: string, name: string): Promise<Project> {
  const trimmed = name.trim();
  if (trimmed === '') throw new Error('El nombre no puede estar vacío');
  return updateProject(id, { name: trimmed });
}

/** Copia el proyecto con sus ideas, su transcripción y su archivo enlazado. El nombre lo pone quien llama. */
export async function duplicateProject(id: string, newName: string): Promise<Project> {
  const db = await getDb();
  const { maxProjects } = getLimits();
  const tx = db.transaction(['projects', 'transcripts', 'ideas', 'handles'], 'readwrite');
  const original = await tx.objectStore('projects').get(id);
  if (!original) throw new NotFoundError(id);
  if ((await tx.objectStore('projects').count()) >= maxProjects) {
    throw new LimitError('maxProjects', maxProjects);
  }

  const copyId = newId();
  const now = nowIso();
  const handle = await tx.objectStore('handles').get(id);
  const { handleKey: _old, ...source } = original.source;
  const copy: Project = {
    ...original,
    id: copyId,
    name: newName.trim() || original.name,
    createdAt: now,
    updatedAt: now,
    source: { ...source, ...(handle ? { handleKey: copyId } : {}) },
  };
  await tx.objectStore('projects').add(copy);
  if (handle) await tx.objectStore('handles').put(handle, copyId);

  const transcript = await tx.objectStore('transcripts').get(id);
  if (transcript) await tx.objectStore('transcripts').put({ ...transcript, projectId: copyId });

  const ideas = await tx.objectStore('ideas').index('by-project').getAll(id);
  for (const idea of ideas) {
    await tx.objectStore('ideas').add({ ...idea, id: newId(), projectId: copyId });
  }
  await tx.done;
  return copy;
}

/** Borra el proyecto y TODO lo suyo (transcripción, ideas, audio, archivo enlazado) en una sola transacción. */
export async function deleteProject(id: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(
    ['projects', 'transcripts', 'ideas', 'audio', 'audioBlocks', 'asrBlocks', 'handles'],
    'readwrite',
  );
  await tx.objectStore('projects').delete(id);
  await tx.objectStore('transcripts').delete(id);
  await tx.objectStore('audio').delete(id);
  await tx.objectStore('audioBlocks').delete(blocksOf(id));
  await tx.objectStore('asrBlocks').delete(blocksOf(id));
  await tx.objectStore('handles').delete(id);
  let cursor = await tx.objectStore('ideas').index('by-project').openCursor(IDBKeyRange.only(id));
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.done;
}

// ---------- Transcripción, ideas, audio, archivo enlazado ----------

export async function getStoredTranscript(
  projectId: string,
): Promise<StoredTranscript | undefined> {
  return (await getDb()).get('transcripts', projectId);
}

/** Guarda la transcripción ya interpretada, conservando el texto original si lo había. */
export async function putParsedTranscript(projectId: string, parsed: Transcript): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('transcripts', 'readwrite');
  const current = await tx.store.get(projectId);
  await tx.store.put({ ...current, projectId, parsed });
  await tx.done;
}

export type { IdeaPatch };

/** Cambia el título, el estado, la marca de favorita o las ediciones de una idea. */
export async function updateIdea(id: string, patch: IdeaPatch): Promise<Idea> {
  const db = await getDb();
  const tx = db.transaction('ideas', 'readwrite');
  const current = await tx.store.get(id);
  if (!current) throw new NotFoundError(id);
  const updated: Idea = { ...current, ...patch };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

/**
 * Añade una idea hecha a partir de otra (duplicar, dividir), respetando el tope de ideas del plan. `source` cambia
 * la idea de origen en la misma transacción: al dividir, o se guardan las dos partes o ninguna.
 */
export async function insertIdea(
  idea: Idea,
  source?: { id: string; patch: IdeaPatch },
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('ideas', 'readwrite');
  const { maxIdeasPerProject } = getLimits();
  const count = await tx.store.index('by-project').count(IDBKeyRange.only(idea.projectId));
  if (count >= maxIdeasPerProject) throw new LimitError('maxIdeasPerProject', maxIdeasPerProject);
  if (source) {
    const current = await tx.store.get(source.id);
    if (!current) throw new NotFoundError(source.id);
    await tx.store.put({ ...current, ...source.patch });
  }
  await tx.store.put(idea);
  await tx.done;
}

/** Guarda el orden de la cola de exportación: la idea `orderedIds[i]` queda en el lugar `i`. Todo o nada. */
export async function setExportOrder(
  projectId: string,
  orderedIds: readonly string[],
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('ideas', 'readwrite');
  const current = await Promise.all(orderedIds.map((id) => tx.store.get(id)));
  const missing = orderedIds.find((_id, i) => current[i]?.projectId !== projectId);
  if (missing !== undefined) {
    // Sin escribir nada: cerrar la transacción vacía y avisar.
    tx.abort();
    await tx.done.catch(() => undefined);
    throw new NotFoundError(missing);
  }
  for (const [index, idea] of current.entries()) {
    if (idea && idea.exportOrder !== index) await tx.store.put({ ...idea, exportOrder: index });
  }
  await tx.done;
}

export async function listIdeas(projectId: string): Promise<Idea[]> {
  return (await getDb()).getAllFromIndex('ideas', 'by-project', projectId);
}

/** Reemplaza todas las ideas de un proyecto. */
export async function replaceIdeas(projectId: string, ideas: Idea[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('ideas', 'readwrite');
  let cursor = await tx.store.index('by-project').openCursor(IDBKeyRange.only(projectId));
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  for (const idea of ideas) await tx.store.put({ ...idea, projectId });
  await tx.done;
}

export type IdeasCommit<T> = {
  /**
   * Transcripción nueva: se guarda en la misma transacción y reemplaza a la anterior. `raw` es el texto
   * original de un SRT/VTT importado; una transcripción hecha por Whisper no lo tiene.
   */
  transcript?: { raw?: RawTranscript; parsed: Transcript };
  /**
   * Recibe las ideas que hay **ahora** en la base (no las que había al empezar un análisis largo, que pueden
   * haber cambiado mientras tanto: la persona marcó una favorita, la renombró, otra pestaña añadió ideas...)
   * y devuelve las que quedan. Tiene que ser síncrona: es parte de la transacción.
   */
  merge: (current: Idea[]) => { ideas: Idea[]; result: T };
  /** Cambios al proyecto una vez conocidas las ideas finales. */
  project?: (
    project: Project,
    ideas: Idea[],
  ) => Partial<Pick<Project, 'stage' | 'source'>> | undefined;
};

/**
 * Cierra un análisis: relee las ideas actuales, escribe las finales, la transcripción nueva (si hay) y el
 * proyecto, **todo o nada** en una sola transacción. Si algo falla o se cancela antes de llamar a esto, no se
 * ha escrito nada.
 */
export async function commitIdeas<T>(projectId: string, commit: IdeasCommit<T>): Promise<T> {
  const db = await getDb();
  const tx = db.transaction(['projects', 'transcripts', 'ideas'], 'readwrite');
  const project = await tx.objectStore('projects').get(projectId);
  if (!project) throw new NotFoundError(projectId);

  const ideasStore = tx.objectStore('ideas');
  const byProject = ideasStore.index('by-project');
  const { ideas, result } = commit.merge(await byProject.getAll(IDBKeyRange.only(projectId)));

  let cursor = await byProject.openCursor(IDBKeyRange.only(projectId));
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  for (const idea of ideas) await ideasStore.put({ ...idea, projectId });
  if (commit.transcript) {
    await tx.objectStore('transcripts').put({ projectId, ...commit.transcript });
  }
  const patch = commit.project?.(project, ideas);
  if (patch || commit.transcript) {
    await tx.objectStore('projects').put({ ...project, ...patch, updatedAt: nowIso() });
  }
  await tx.done;
  return result;
}

/** Cuántas ideas tiene cada proyecto (para las tarjetas de la lista). */
export async function countIdeasByProject(): Promise<Record<string, number>> {
  const db = await getDb();
  const counts: Record<string, number> = {};
  const tx = db.transaction('ideas');
  for await (const cursor of tx.store.index('by-project').iterate()) {
    counts[cursor.key] = (counts[cursor.key] ?? 0) + 1;
  }
  return counts;
}

// ---------- Audio por bloques y transcripción por bloques (Fase 4) ----------
//
// Excepción a la regla de "no escribir nada hasta el final" de `commitIdeas`: aquí cada bloque se guarda en
// cuanto está listo, a propósito, porque es lo que permite pausar y reanudar una transcripción de horas sin
// perder lo hecho. Lo que NUNCA se escribe a medias son las ideas: esas siguen confirmándose de una sola vez.

/** Todas las claves `[proyecto, índice]` de un proyecto. */
const blocksOf = (projectId: string) => IDBKeyRange.bound([projectId, 0], [projectId, Infinity]);

export async function getAudioMeta(projectId: string): Promise<StoredAudio | undefined> {
  return (await getDb()).get('audio', projectId);
}

/** La curva de energía del audio, solo si la extracción terminó (una curva a medias engañaría al puntaje). */
export async function getEnergyTrack(projectId: string): Promise<EnergyTrack | undefined> {
  const meta = await getAudioMeta(projectId);
  if (!meta || meta.blocksDone < meta.blockCount) return undefined;
  return { stepSeconds: meta.energyStepSeconds, db: meta.energy };
}

/** Empieza (o reempieza) la extracción de un proyecto: borra todo lo anterior de audio y de transcripción por bloques. */
export async function startAudio(meta: StoredAudio): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['audio', 'audioBlocks', 'asrBlocks'], 'readwrite');
  await tx.objectStore('audioBlocks').delete(blocksOf(meta.projectId));
  await tx.objectStore('asrBlocks').delete(blocksOf(meta.projectId));
  await tx.objectStore('audio').put(meta);
  await tx.done;
}

/**
 * Guarda un bloque de audio y, en la misma transacción, lo marca como hecho y copia su energía. Solo acepta el
 * bloque que toca (`blocksDone`): así dos pestañas o un reintento no dejan huecos ni duplicados.
 */
export async function putAudioBlock(
  projectId: string,
  index: number,
  pcm: Int16Array,
  energy: Float32Array,
  energyOffset: number,
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['audio', 'audioBlocks'], 'readwrite');
  const meta = await tx.objectStore('audio').get(projectId);
  if (!meta) throw new NotFoundError(projectId);
  if (meta.blocksDone !== index) {
    throw new Error(`Se esperaba el bloque ${meta.blocksDone} y llegó el ${index}`);
  }
  await tx.objectStore('audioBlocks').put({ projectId, index, pcm });
  const room = Math.max(0, meta.energy.length - energyOffset);
  meta.energy.set(energy.subarray(0, room), energyOffset);
  await tx.objectStore('audio').put({ ...meta, blocksDone: index + 1 });
  await tx.done;
}

export async function getAudioBlock(
  projectId: string,
  index: number,
): Promise<Int16Array | undefined> {
  return (await (await getDb()).get('audioBlocks', [projectId, index]))?.pcm;
}

export async function putAsrBlock(block: StoredAsrBlock): Promise<void> {
  await (await getDb()).put('asrBlocks', block);
}

/** Los bloques transcritos, en orden. */
export async function listAsrBlocks(projectId: string): Promise<StoredAsrBlock[]> {
  return (await getDb()).getAll('asrBlocks', blocksOf(projectId));
}

/** Descarta lo transcrito por bloques (por ejemplo, al cambiar de motor), conservando el audio. */
export async function clearAsrBlocks(projectId: string): Promise<void> {
  await (await getDb()).delete('asrBlocks', blocksOf(projectId));
}

/** Descarta TODO el trabajo a medias de un proyecto: audio por bloques, energía y transcripción por bloques. */
export async function discardProcessing(projectId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['audio', 'audioBlocks', 'asrBlocks'], 'readwrite');
  await tx.objectStore('audio').delete(projectId);
  await tx.objectStore('audioBlocks').delete(blocksOf(projectId));
  await tx.objectStore('asrBlocks').delete(blocksOf(projectId));
  await tx.done;
}

export async function getHandle(projectId: string): Promise<FileSystemFileHandle | undefined> {
  return (await getDb()).get('handles', projectId);
}

// ---------- Exportar e importar ----------

export async function exportProject(id: string, appVersion?: string): Promise<TijoProjectFile> {
  const db = await getDb();
  const tx = db.transaction(['projects', 'transcripts', 'ideas']);
  const project = await tx.objectStore('projects').get(id);
  if (!project) throw new NotFoundError(id);
  const transcript = (await tx.objectStore('transcripts').get(id)) ?? null;
  const ideas = await tx.objectStore('ideas').index('by-project').getAll(id);
  return buildProjectFile({ project, transcript, ideas, appVersion, exportedAt: nowIso() });
}

/** Guarda un proyecto importado (ya validado) con identificadores nuevos. Respeta el límite del plan. */
export async function importPrepared(prepared: PreparedImport): Promise<Project> {
  const db = await getDb();
  const { maxProjects } = getLimits();
  const tx = db.transaction(['projects', 'transcripts', 'ideas'], 'readwrite');
  if ((await tx.objectStore('projects').count()) >= maxProjects) {
    throw new LimitError('maxProjects', maxProjects);
  }
  await tx.objectStore('projects').add(prepared.project);
  if (prepared.transcript) await tx.objectStore('transcripts').put(prepared.transcript);
  for (const idea of prepared.ideas) await tx.objectStore('ideas').add(idea);
  await tx.done;
  return prepared.project;
}

export async function importProjectFile(file: TijoProjectFile): Promise<Project> {
  return importPrepared(prepareImport(file, newId, nowIso()));
}

// ---------- Ajustes ----------

const SETTINGS_KEY = 'app';

export async function getSettings(): Promise<Settings> {
  return normalizeSettings(await (await getDb()).get('settings', SETTINGS_KEY));
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const db = await getDb();
  const tx = db.transaction('settings', 'readwrite');
  const merged = normalizeSettings({
    ...normalizeSettings(await tx.store.get(SETTINGS_KEY)),
    ...patch,
  });
  await tx.store.put(merged, SETTINGS_KEY);
  await tx.done;
  return merged;
}

/** Borra solo las claves de API; el resto de los ajustes se queda. */
export async function clearApiKeys(): Promise<Settings> {
  return saveSettings({ apiKeys: {} });
}

/** "Borrar todos los datos de Tijo": la base de datos completa y las preferencias de tema e idioma. */
export async function deleteAllData(options: { onBlocked?: () => void } = {}): Promise<void> {
  await closeDb();
  // `blocked` solo se dispara si otra pestaña no cierra su conexión (las de Tijo sí lo hacen, ver
  // `blocking` arriba): se avisa a quien llama y el borrado sigue esperando a que se libere.
  await deleteDB(DB_NAME, { blocked: () => options.onBlocked?.() });
  try {
    for (const key of Object.keys(localStorage).filter((k) => k.startsWith('tijo.'))) {
      localStorage.removeItem(key);
    }
  } catch {
    // Sin acceso al almacenamiento no hay nada que borrar.
  }
}

// ---------- Espacio usado ----------

export type StorageEstimate = { usage: number; quota: number };

export async function getStorageEstimate(): Promise<StorageEstimate | null> {
  try {
    const estimate = await navigator.storage.estimate();
    if (estimate.quota === undefined) return null;
    return { usage: estimate.usage ?? 0, quota: estimate.quota };
  } catch {
    return null;
  }
}
