import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseProjectFile } from '../../src/core/project-file';
import { DEFAULT_SETTINGS } from '../../src/core/settings';
import { getLimits } from '../../src/plans/limits';
import {
  DB_NAME,
  DB_VERSION,
  LimitError,
  NotFoundError,
  clearApiKeys,
  closeDb,
  countIdeasByProject,
  createProject,
  deleteAllData,
  deleteProject,
  duplicateProject,
  exportProject,
  clearAsrBlocks,
  discardProcessing,
  getAudioBlock,
  getAudioMeta,
  getDb,
  getEnergyTrack,
  getHandle,
  getProject,
  getSettings,
  getStoredTranscript,
  importProjectFile,
  insertIdea,
  listAsrBlocks,
  listIdeas,
  listProjects,
  putAsrBlock,
  putAudioBlock,
  putParsedTranscript,
  renameProject,
  replaceIdeas,
  saveSettings,
  setExportOrder,
  startAudio,
  updateProject,
  type StoredAudio,
} from '../../src/storage/db';
import { fakeHandle, makeIdea, makeTranscript, newProjectInput } from '../helpers/builders';

// Cada prueba parte de una base de datos vacía y nueva.
beforeEach(async () => {
  await closeDb();
  (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('insertIdea', () => {
  it('añade la idea y cambia la de origen en la misma operación', async () => {
    const { id } = await createProject(newProjectInput());
    await replaceIdeas(id, [makeIdea(id, 1)]);
    const source = makeIdea(id, 1);
    await insertIdea(makeIdea(id, 2), { id: source.id, patch: { title: 'Primera parte' } });
    expect((await listIdeas(id)).map((idea) => idea.title)).toEqual(['Primera parte', 'Idea 2']);
  });

  it('si la idea de origen ya no existe, no añade nada', async () => {
    const { id } = await createProject(newProjectInput());
    await expect(insertIdea(makeIdea(id, 2), { id: 'x', patch: {} })).rejects.toThrow(
      NotFoundError,
    );
    expect(await listIdeas(id)).toEqual([]);
  });

  it('respeta el tope de ideas del plan y no toca la de origen', async () => {
    const { id } = await createProject(newProjectInput());
    const { maxIdeasPerProject } = getLimits();
    await replaceIdeas(
      id,
      Array.from({ length: maxIdeasPerProject }, (_, n) => makeIdea(id, n)),
    );
    const source = makeIdea(id, 0);
    const adding = insertIdea(makeIdea(id, 999), { id: source.id, patch: { title: 'Otra' } });
    await expect(adding).rejects.toMatchObject({ limit: 'maxIdeasPerProject' });
    const stored = await listIdeas(id);
    expect(stored).toHaveLength(maxIdeasPerProject);
    expect(stored.some((idea) => idea.title === 'Otra')).toBe(false);
  });
});

/** Datos de audio extraído de 3 bloques(energía cada 0,1 s: 10 valores por segundo). */
const makeAudioMeta = (projectId: string, patch: Partial<StoredAudio> = {}): StoredAudio => ({
  projectId,
  fileName: 'video.mp4',
  fileSize: 1000,
  duration: 650,
  sampleRate: 16000,
  blockSeconds: 300,
  overlapSeconds: 2,
  blockCount: 3,
  blocksDone: 0,
  energyStepSeconds: 0.1,
  energy: new Float32Array(6502),
  ...patch,
});

const makeAsrBlock = (projectId: string, index: number) => ({
  projectId,
  index,
  engine: 'local-whisper-base',
  language: 'es',
  coreStart: index * 300,
  coreEnd: (index + 1) * 300,
  isLast: false,
  words: [{ text: 'hola', start: index * 300 + 1, end: index * 300 + 1.4 }],
});

describe('setExportOrder', () => {
  it('guarda el lugar de cada idea en la cola', async () => {
    const { id } = await createProject(newProjectInput());
    const [a, b] = [makeIdea(id, 1), makeIdea(id, 2)];
    await replaceIdeas(id, [a, b]);
    await setExportOrder(id, [b.id, a.id]);
    const stored = await listIdeas(id);
    expect(stored.find((idea) => idea.id === b.id)?.exportOrder).toBe(0);
    expect(stored.find((idea) => idea.id === a.id)?.exportOrder).toBe(1);
  });

  it('no guarda nada si una idea no es del proyecto', async () => {
    const { id } = await createProject(newProjectInput());
    const a = makeIdea(id, 1);
    await replaceIdeas(id, [a]);
    await expect(setExportOrder(id, [a.id, 'otra'])).rejects.toBeInstanceOf(NotFoundError);
    expect((await listIdeas(id))[0]?.exportOrder).toBeUndefined();
  });
});

describe('estructura', () => {
  it('crea todos los almacenes esperados', async () => {
    const db = await getDb();
    expect(db.name).toBe(DB_NAME);
    expect(db.version).toBe(DB_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual(
      [
        'asrBlocks',
        'audio',
        'audioBlocks',
        'handles',
        'ideas',
        'projects',
        'settings',
        'transcripts',
      ].sort(),
    );
  });

  it('actualiza una base de la versión 1 (Fase 2) sin perder los proyectos y vacía el almacén de audio viejo', async () => {
    // Se reconstruye la base tal como la dejaba la Fase 2 (versión 1) y se abre con el código actual.
    const legacy = await openDB(DB_NAME, 1, {
      upgrade(db) {
        const projects = db.createObjectStore('projects', { keyPath: 'id' });
        projects.createIndex('by-updated', 'updatedAt');
        db.createObjectStore('transcripts', { keyPath: 'projectId' });
        const ideas = db.createObjectStore('ideas', { keyPath: 'id' });
        ideas.createIndex('by-project', 'projectId');
        db.createObjectStore('audio', { keyPath: 'projectId' });
        db.createObjectStore('handles');
        db.createObjectStore('settings');
      },
    });
    const project = {
      id: 'p-viejo',
      name: 'Antes de la Fase 4',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
      schemaVersion: 1,
      source: { kind: 'video', fileName: 'a.mp4', size: 10, duration: 5 },
      settings: newProjectInput().settings,
      stage: 'created',
    };
    await legacy.put('projects', project);
    await legacy.put('audio', { projectId: 'p-viejo', blob: 'forma vieja', sampleRate: 16000 });
    legacy.close();

    const db = await getDb();
    expect(db.version).toBe(DB_VERSION);
    expect([...db.objectStoreNames]).toEqual(expect.arrayContaining(['audioBlocks', 'asrBlocks']));
    expect(await getProject('p-viejo')).toEqual(project);
    expect(await getAudioMeta('p-viejo')).toBeUndefined();
  });
});

describe('crear y leer proyectos', () => {
  it('crea un proyecto en etapa "created" con id, fechas y versión de esquema', async () => {
    const project = await createProject(newProjectInput({ name: '  Mi proyecto  ' }));
    expect(project.name).toBe('Mi proyecto');
    expect(project.stage).toBe('created');
    expect(project.schemaVersion).toBe(1);
    expect(project.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(project.createdAt).toBe(project.updatedAt);
    expect(await getProject(project.id)).toEqual(project);
  });

  it('listProjects devuelve primero el más recientemente modificado', async () => {
    const a = await createProject(newProjectInput({ name: 'A' }));
    await wait(5);
    const b = await createProject(newProjectInput({ name: 'B' }));
    expect((await listProjects()).map((p) => p.name)).toEqual(['B', 'A']);
    await wait(5);
    await renameProject(a.id, 'A renombrado');
    expect((await listProjects()).map((p) => p.name)).toEqual(['A renombrado', 'B']);
    expect(b.id).not.toBe(a.id);
  });

  it('guarda el archivo enlazado y deja la clave en el proyecto', async () => {
    const project = await createProject(newProjectInput(), { handle: fakeHandle('video.mp4') });
    expect(project.source.handleKey).toBe(project.id);
    expect(await getHandle(project.id)).toMatchObject({ name: 'video.mp4' });
  });

  it('guarda una transcripción pegada sin interpretar', async () => {
    const project = await createProject(newProjectInput(), {
      rawTranscript: { text: 'Hola mundo', format: 'txt' },
    });
    expect(await getStoredTranscript(project.id)).toEqual({
      projectId: project.id,
      raw: { text: 'Hola mundo', format: 'txt' },
    });
  });
});

describe('límite del plan', () => {
  it('permite exactamente el máximo de proyectos y rechaza el siguiente', async () => {
    const { maxProjects } = getLimits();
    for (let i = 0; i < maxProjects; i += 1)
      await createProject(newProjectInput({ name: `P${i}` }));
    expect(await listProjects()).toHaveLength(maxProjects);

    await expect(createProject(newProjectInput())).rejects.toMatchObject({
      name: 'LimitError',
      limit: 'maxProjects',
      max: maxProjects,
    });
    expect(await listProjects()).toHaveLength(maxProjects);
  });

  it('el límite también frena duplicar e importar', async () => {
    const { maxProjects } = getLimits();
    const first = await createProject(newProjectInput());
    const file = await exportProject(first.id);
    for (let i = 1; i < maxProjects; i += 1) await createProject(newProjectInput());

    await expect(duplicateProject(first.id, 'copia')).rejects.toBeInstanceOf(LimitError);
    await expect(importProjectFile(file)).rejects.toBeInstanceOf(LimitError);
  });
});

describe('renombrar y actualizar', () => {
  it('renombra recortando espacios y actualiza la fecha de modificación', async () => {
    const project = await createProject(newProjectInput());
    await wait(5);
    const renamed = await renameProject(project.id, '  Nuevo nombre ');
    expect(renamed.name).toBe('Nuevo nombre');
    expect(renamed.updatedAt > project.updatedAt).toBe(true);
    expect(renamed.createdAt).toBe(project.createdAt);
  });

  it('no deja un nombre vacío y no toca nada si falla', async () => {
    const project = await createProject(newProjectInput({ name: 'Original' }));
    await expect(renameProject(project.id, '   ')).rejects.toThrow();
    expect((await getProject(project.id))?.name).toBe('Original');
  });

  it('actualizar un proyecto que no existe lanza NotFoundError', async () => {
    await expect(updateProject('no-existe', { stage: 'audio' })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(renameProject('no-existe', 'x')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('duplicar', () => {
  it('copia proyecto, ideas, transcripción y archivo enlazado con identificadores nuevos', async () => {
    const original = await createProject(newProjectInput({ name: 'Original' }), {
      handle: fakeHandle(),
      rawTranscript: { text: 'texto', format: 'txt' },
    });
    await replaceIdeas(original.id, [makeIdea(original.id, 1), makeIdea(original.id, 2)]);
    await putParsedTranscript(original.id, makeTranscript());
    await updateProject(original.id, { stage: 'ideated' });

    const copy = await duplicateProject(original.id, 'Original (copia)');

    expect(copy.id).not.toBe(original.id);
    expect(copy.name).toBe('Original (copia)');
    expect(copy.stage).toBe('ideated');
    expect(copy.source.handleKey).toBe(copy.id);
    expect(await getHandle(copy.id)).toBeTruthy();
    expect((await getStoredTranscript(copy.id))?.parsed?.language).toBe('es');
    expect((await getStoredTranscript(copy.id))?.raw?.text).toBe('texto');

    const copiedIdeas = await listIdeas(copy.id);
    const originalIdeas = await listIdeas(original.id);
    expect(copiedIdeas).toHaveLength(2);
    expect(originalIdeas).toHaveLength(2);
    expect(copiedIdeas.every((i) => i.projectId === copy.id)).toBe(true);
    expect(new Set([...copiedIdeas, ...originalIdeas].map((i) => i.id)).size).toBe(4);
  });

  it('modificar la copia no altera el original', async () => {
    const original = await createProject(newProjectInput({ name: 'Original' }));
    const copy = await duplicateProject(original.id, 'Copia');
    await renameProject(copy.id, 'Otra cosa');
    expect((await getProject(original.id))?.name).toBe('Original');
  });

  it('duplicar un proyecto que no existe lanza NotFoundError', async () => {
    await expect(duplicateProject('no-existe', 'x')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('eliminar', () => {
  it('borra el proyecto y TODO lo suyo, sin tocar a los demás', async () => {
    const doomed = await createProject(newProjectInput({ name: 'Borrar' }), {
      handle: fakeHandle(),
      rawTranscript: { text: 'x', format: 'txt' },
    });
    const keeper = await createProject(newProjectInput({ name: 'Conservar' }), {
      handle: fakeHandle(),
    });
    await replaceIdeas(doomed.id, [makeIdea(doomed.id, 1), makeIdea(doomed.id, 2)]);
    await replaceIdeas(keeper.id, [makeIdea(keeper.id, 1)]);
    for (const id of [doomed.id, keeper.id]) {
      await startAudio(makeAudioMeta(id));
      await putAudioBlock(id, 0, new Int16Array([1, 2, 3]), new Float32Array([-20, -30]), 0);
      await putAsrBlock(makeAsrBlock(id, 0));
    }

    await deleteProject(doomed.id);

    expect(await getProject(doomed.id)).toBeUndefined();
    expect(await getStoredTranscript(doomed.id)).toBeUndefined();
    expect(await listIdeas(doomed.id)).toEqual([]);
    expect(await getAudioMeta(doomed.id)).toBeUndefined();
    expect(await getAudioBlock(doomed.id, 0)).toBeUndefined();
    expect(await listAsrBlocks(doomed.id)).toEqual([]);
    expect(await getHandle(doomed.id)).toBeUndefined();

    expect(await getProject(keeper.id)).toBeDefined();
    expect(await listIdeas(keeper.id)).toHaveLength(1);
    expect(await getAudioMeta(keeper.id)).toBeDefined();
    expect(await getAudioBlock(keeper.id, 0)).toEqual(new Int16Array([1, 2, 3]));
    expect(await listAsrBlocks(keeper.id)).toHaveLength(1);
    expect(await getHandle(keeper.id)).toBeDefined();
  });

  it('borrar un proyecto que no existe no falla', async () => {
    await expect(deleteProject('no-existe')).resolves.toBeUndefined();
  });
});

describe('ideas', () => {
  it('replaceIdeas reemplaza todo el conjunto y countIdeasByProject cuenta por proyecto', async () => {
    const a = await createProject(newProjectInput({ name: 'A' }));
    const b = await createProject(newProjectInput({ name: 'B' }));
    await replaceIdeas(a.id, [makeIdea(a.id, 1), makeIdea(a.id, 2), makeIdea(a.id, 3)]);
    await replaceIdeas(b.id, [makeIdea(b.id, 1)]);
    expect(await countIdeasByProject()).toEqual({ [a.id]: 3, [b.id]: 1 });

    await replaceIdeas(a.id, [makeIdea(a.id, 9)]);
    expect((await listIdeas(a.id)).map((i) => i.title)).toEqual(['Idea 9']);
    expect(await countIdeasByProject()).toEqual({ [a.id]: 1, [b.id]: 1 });
  });
});

describe('exportar e importar', () => {
  it('exporta sin el archivo enlazado y el resultado es un .tijo.json válido', async () => {
    const project = await createProject(newProjectInput(), {
      handle: fakeHandle(),
      rawTranscript: { text: 'hola', format: 'txt' },
    });
    await replaceIdeas(project.id, [makeIdea(project.id, 1)]);

    const file = await exportProject(project.id, '0.1.0');
    expect(JSON.stringify(file)).not.toContain('handleKey');
    expect(file.appVersion).toBe('0.1.0');
    expect(parseProjectFile(JSON.parse(JSON.stringify(file))).ok).toBe(true);
  });

  it('importar crea un proyecto nuevo con ideas y transcripción, sin archivo enlazado', async () => {
    const original = await createProject(newProjectInput({ name: 'Original' }), {
      handle: fakeHandle(),
      rawTranscript: { text: 'hola', format: 'txt' },
    });
    await replaceIdeas(original.id, [makeIdea(original.id, 1), makeIdea(original.id, 2)]);
    const file = await exportProject(original.id);

    const imported = await importProjectFile(file);

    expect(imported.id).not.toBe(original.id);
    expect(imported.name).toBe('Original');
    expect(imported.source.handleKey).toBeUndefined();
    expect(await getHandle(imported.id)).toBeUndefined();
    expect(await listIdeas(imported.id)).toHaveLength(2);
    expect((await getStoredTranscript(imported.id))?.raw?.text).toBe('hola');
    // El original queda intacto.
    expect(await listIdeas(original.id)).toHaveLength(2);
  });

  it('importar dos veces el mismo archivo crea dos proyectos distintos', async () => {
    const original = await createProject(newProjectInput());
    const file = await exportProject(original.id);
    const one = await importProjectFile(file);
    const two = await importProjectFile(file);
    expect(new Set([original.id, one.id, two.id]).size).toBe(3);
    expect(await listProjects()).toHaveLength(3);
  });

  it('ida y vuelta por un archivo: favorita, tiempos estimados y códigos de razones sobreviven', async () => {
    // zod ignora en silencio los campos que el esquema no conoce: si `favorite` o `wordTimings` no estuvieran
    // cableados en el esquema del archivo, se perderían sin ningún error. Esta prueba pasa por el JSON real.
    const original = await createProject(newProjectInput({ name: 'Con todo' }));
    const transcript = { ...makeTranscript(), wordTimings: 'estimated' as const };
    await putParsedTranscript(original.id, transcript);
    await replaceIdeas(original.id, [
      makeIdea(original.id, 1, {
        favorite: true,
        why: ['@hook.question', '@number.concrete', 'Texto libre de una IA'],
        tags: ['@question', '@number'],
      }),
      makeIdea(original.id, 2, { status: 'favorite' }), // estado heredado del formato anterior
      makeIdea(original.id, 3, { status: 'selected', favorite: true }),
    ]);

    const onDisk: unknown = JSON.parse(JSON.stringify(await exportProject(original.id)));
    const parsed = parseProjectFile(onDisk);
    if (!parsed.ok) throw new Error('el archivo exportado no es válido');
    const imported = await importProjectFile(parsed.file);

    const stored = await getStoredTranscript(imported.id);
    expect(stored?.parsed?.wordTimings).toBe('estimated');
    const ideas = (await listIdeas(imported.id)).sort((a, b) => a.start - b.start);
    expect(ideas[0]).toMatchObject({
      favorite: true,
      why: ['@hook.question', '@number.concrete', 'Texto libre de una IA'],
      tags: ['@question', '@number'],
    });
    expect(ideas[1]?.status).toBe('favorite');
    expect(ideas[2]).toMatchObject({ status: 'selected', favorite: true });
    expect(ideas[1]).not.toHaveProperty('favorite'); // lo que no estaba, no aparece
  });

  it('exportar un proyecto que no existe lanza NotFoundError', async () => {
    await expect(exportProject('no-existe')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('ajustes', () => {
  it('sin nada guardado devuelve los ajustes por defecto', async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('saveSettings combina con lo guardado y persiste', async () => {
    await saveSettings({ transcriptionEngine: 'groq' });
    await saveSettings({ apiKeys: { groq: 'gsk_123' }, defaultMaxLen: 45 });
    expect(await getSettings()).toMatchObject({
      transcriptionEngine: 'groq',
      apiKeys: { groq: 'gsk_123' },
      defaultMaxLen: 45,
    });
  });

  it('normaliza valores inválidos al guardar', async () => {
    const saved = await saveSettings({ defaultMinLen: 1, defaultMaxLen: 9999 });
    expect(saved).toMatchObject({ defaultMinLen: 10, defaultMaxLen: 90 });
  });

  it('clearApiKeys borra solo las claves', async () => {
    await saveSettings({ ideasProvider: 'gemini', apiKeys: { gemini: 'k1', openai: 'k2' } });
    const after = await clearApiKeys();
    expect(after.apiKeys).toEqual({});
    expect(after.ideasProvider).toBe('gemini');
    expect((await getSettings()).apiKeys).toEqual({});
  });
});

describe('borrar todos los datos', () => {
  it('elimina proyectos y ajustes, y la app sigue funcionando después', async () => {
    const project = await createProject(newProjectInput());
    await saveSettings({ apiKeys: { groq: 'secreta' } });

    await deleteAllData();

    expect(await listProjects()).toEqual([]);
    expect(await getProject(project.id)).toBeUndefined();
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
    expect((await createProject(newProjectInput())).stage).toBe('created');
  });
});

describe('audio y transcripción por bloques (Fase 4)', () => {
  it('guarda los bloques en orden, marca el avance y copia la energía de cada uno', async () => {
    await startAudio(makeAudioMeta('p'));
    await putAudioBlock('p', 0, new Int16Array([1, 2]), Float32Array.from([-10, -20, -30]), 0);
    await putAudioBlock('p', 1, new Int16Array([3, 4]), Float32Array.from([-40, -50]), 3000);

    const meta = await getAudioMeta('p');
    expect(meta?.blocksDone).toBe(2);
    expect(Array.from(meta?.energy.subarray(0, 3) ?? [])).toEqual([-10, -20, -30]);
    expect(Array.from(meta?.energy.subarray(3000, 3002) ?? [])).toEqual([-40, -50]);
    expect(await getAudioBlock('p', 1)).toEqual(new Int16Array([3, 4]));
  });

  it('solo acepta el bloque que toca: no deja huecos ni duplicados', async () => {
    await startAudio(makeAudioMeta('p'));
    await expect(putAudioBlock('p', 1, new Int16Array(1), new Float32Array(1), 0)).rejects.toThrow(
      /Se esperaba el bloque 0/,
    );
    await putAudioBlock('p', 0, new Int16Array(1), new Float32Array(1), 0);
    await expect(putAudioBlock('p', 0, new Int16Array(1), new Float32Array(1), 0)).rejects.toThrow(
      /Se esperaba el bloque 1/,
    );
    expect((await getAudioMeta('p'))?.blocksDone).toBe(1);
  });

  it('un bloque que falla a mitad de la transacción no deja nada a medias', async () => {
    await startAudio(makeAudioMeta('p'));
    await expect(
      putAudioBlock('p', 2, new Int16Array(1), new Float32Array(1), 0),
    ).rejects.toThrow();
    expect(await getAudioBlock('p', 2)).toBeUndefined();
    expect((await getAudioMeta('p'))?.blocksDone).toBe(0);
  });

  it('un proyecto que no existe no puede recibir bloques', async () => {
    await expect(
      putAudioBlock('nada', 0, new Int16Array(1), new Float32Array(1), 0),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('una energía más larga que la reservada no se sale de su lugar', async () => {
    await startAudio(makeAudioMeta('p', { energy: new Float32Array(4) }));
    await putAudioBlock('p', 0, new Int16Array(1), Float32Array.from([1, 2, 3, 4, 5, 6]), 2);
    expect(Array.from((await getAudioMeta('p'))?.energy ?? [])).toEqual([0, 0, 1, 2]);
  });

  it('la energía solo se entrega cuando la extracción terminó', async () => {
    await startAudio(makeAudioMeta('p', { blockCount: 2 }));
    await putAudioBlock('p', 0, new Int16Array(1), Float32Array.from([-20]), 0);
    expect(await getEnergyTrack('p')).toBeUndefined();
    await putAudioBlock('p', 1, new Int16Array(1), Float32Array.from([-30]), 3000);
    const track = await getEnergyTrack('p');
    expect(track?.stepSeconds).toBe(0.1);
    expect(track?.db[0]).toBe(-20);
    expect(track?.db[3000]).toBe(-30);
  });

  it('empezar de nuevo borra los bloques de audio y de transcripción anteriores', async () => {
    await startAudio(makeAudioMeta('p'));
    await putAudioBlock('p', 0, new Int16Array(1), new Float32Array(1), 0);
    await putAsrBlock(makeAsrBlock('p', 0));

    await startAudio(makeAudioMeta('p', { fileSize: 2000 }));

    expect((await getAudioMeta('p'))?.blocksDone).toBe(0);
    expect(await getAudioBlock('p', 0)).toBeUndefined();
    expect(await listAsrBlocks('p')).toEqual([]);
  });

  it('los bloques transcritos se guardan, se listan en orden y no se mezclan entre proyectos', async () => {
    await putAsrBlock(makeAsrBlock('p', 2));
    await putAsrBlock(makeAsrBlock('p', 0));
    await putAsrBlock(makeAsrBlock('otro', 0));

    const blocks = await listAsrBlocks('p');
    expect(blocks.map((b) => b.index)).toEqual([0, 2]);
    expect(blocks[0]).toEqual(makeAsrBlock('p', 0));
  });

  it('clearAsrBlocks descarta solo la transcripción por bloques y conserva el audio', async () => {
    await startAudio(makeAudioMeta('p'));
    await putAudioBlock('p', 0, new Int16Array([7]), new Float32Array(1), 0);
    await putAsrBlock(makeAsrBlock('p', 0));

    await clearAsrBlocks('p');

    expect(await listAsrBlocks('p')).toEqual([]);
    expect(await getAudioBlock('p', 0)).toEqual(new Int16Array([7]));
  });

  it('discardProcessing descarta todo el trabajo a medias de ese proyecto y de ningún otro', async () => {
    for (const id of ['p', 'q']) {
      await startAudio(makeAudioMeta(id));
      await putAudioBlock(id, 0, new Int16Array(1), new Float32Array(1), 0);
      await putAsrBlock(makeAsrBlock(id, 0));
    }
    await discardProcessing('p');

    expect(await getAudioMeta('p')).toBeUndefined();
    expect(await getAudioBlock('p', 0)).toBeUndefined();
    expect(await listAsrBlocks('p')).toEqual([]);
    expect(await getAudioMeta('q')).toBeDefined();
    expect(await listAsrBlocks('q')).toHaveLength(1);
  });

  it('duplicar un proyecto NO copia el audio (pesa mucho); la copia puede extraerlo de nuevo', async () => {
    const original = await createProject(newProjectInput({ name: 'Original' }));
    await startAudio(makeAudioMeta(original.id));
    await putAudioBlock(original.id, 0, new Int16Array(1), new Float32Array(1), 0);

    const copy = await duplicateProject(original.id, 'Copia');

    expect(await getAudioMeta(copy.id)).toBeUndefined();
    expect(await getAudioMeta(original.id)).toBeDefined();
  });
});
