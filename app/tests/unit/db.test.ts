import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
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
  getAudio,
  getDb,
  getHandle,
  getProject,
  getSettings,
  getStoredTranscript,
  importProjectFile,
  listIdeas,
  listProjects,
  putAudio,
  putParsedTranscript,
  renameProject,
  replaceIdeas,
  saveSettings,
  updateProject,
} from '../../src/storage/db';
import { fakeHandle, makeIdea, makeTranscript, newProjectInput } from '../helpers/builders';

// Cada prueba parte de una base de datos vacía y nueva.
beforeEach(async () => {
  await closeDb();
  (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('estructura', () => {
  it('crea todos los almacenes esperados', async () => {
    const db = await getDb();
    expect(db.name).toBe(DB_NAME);
    expect(db.version).toBe(DB_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual(
      ['audio', 'handles', 'ideas', 'projects', 'settings', 'transcripts'].sort(),
    );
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
    await putAudio({
      projectId: doomed.id,
      blob: new Blob(['audio']),
      sampleRate: 16000,
      duration: 5,
    });
    await putAudio({
      projectId: keeper.id,
      blob: new Blob(['audio']),
      sampleRate: 16000,
      duration: 5,
    });

    await deleteProject(doomed.id);

    expect(await getProject(doomed.id)).toBeUndefined();
    expect(await getStoredTranscript(doomed.id)).toBeUndefined();
    expect(await listIdeas(doomed.id)).toEqual([]);
    expect(await getAudio(doomed.id)).toBeUndefined();
    expect(await getHandle(doomed.id)).toBeUndefined();

    expect(await getProject(keeper.id)).toBeDefined();
    expect(await listIdeas(keeper.id)).toHaveLength(1);
    expect(await getAudio(keeper.id)).toBeDefined();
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
