import { describe, expect, it } from 'vitest';
import {
  PROJECT_FILE_FORMAT,
  PROJECT_FILE_VERSION,
  buildProjectFile,
  parseProjectFile,
  prepareImport,
} from '../../src/core/project-file';
import type { ClipEdits, Project } from '../../src/core/types';
import { makeIdea, makeTranscript, newProjectInput } from '../helpers/builders';

function project(overrides: Partial<Project> = {}): Project {
  const input = newProjectInput();
  return {
    id: 'p1',
    name: input.name,
    createdAt: '2026-12-20T09:00:00.000Z',
    updatedAt: '2026-12-20T09:30:00.000Z',
    schemaVersion: 1,
    source: { ...input.source, handleKey: 'p1' },
    settings: input.settings,
    stage: 'ideated',
    ...overrides,
  };
}

const exportedAt = '2026-12-20T12:00:00.000Z';

describe('buildProjectFile', () => {
  it('no lleva el archivo enlazado ni el projectId de las ideas', () => {
    const file = buildProjectFile({
      project: project(),
      transcript: { projectId: 'p1', parsed: makeTranscript() },
      ideas: [makeIdea('p1', 1)],
      appVersion: '0.1.0',
      exportedAt,
    });
    expect(file.format).toBe(PROJECT_FILE_FORMAT);
    expect(file.schemaVersion).toBe(PROJECT_FILE_VERSION);
    expect(file.appVersion).toBe('0.1.0');
    expect(file.project.source).not.toHaveProperty('handleKey');
    expect(file.ideas[0]).not.toHaveProperty('projectId');
    expect(file.transcript).not.toHaveProperty('projectId');
    expect(JSON.stringify(file)).not.toContain('handleKey');
  });

  it('sin transcripción, el campo es null', () => {
    const file = buildProjectFile({ project: project(), transcript: null, ideas: [], exportedAt });
    expect(file.transcript).toBeNull();
  });

  it('el JSON resultante se vuelve a leer como válido (ida y vuelta)', () => {
    const file = buildProjectFile({
      project: project(),
      transcript: {
        projectId: 'p1',
        parsed: makeTranscript(),
        raw: { text: '1\n00:00:01,000 --> 00:00:02,000\nHola', format: 'srt' },
      },
      ideas: [makeIdea('p1', 1), makeIdea('p1', 2, { status: 'favorite' })],
      exportedAt,
    });
    const result = parseProjectFile(JSON.parse(JSON.stringify(file)));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.file).toEqual(file);
  });
});

describe('ediciones de clip', () => {
  const edits: ClipEdits = {
    start: 101.5,
    end: 130.25,
    crop: { mode: 'manual', x: 0.31, ratio: '4:5' },
    captions: {
      style: 'karaoke',
      fontSize: 90,
      position: 0.2,
      lines: 1,
      textOverrides: { '12': 'corregida', '13': '' },
    },
    hookText: 'Mira esto',
  };
  const fileWith = (value: ClipEdits) =>
    buildProjectFile({
      project: project(),
      transcript: null,
      ideas: [makeIdea('p1', 1, { edits: value })],
      exportedAt,
    });

  it('sobreviven a exportar e importar el proyecto', () => {
    const result = parseProjectFile(JSON.parse(JSON.stringify(fileWith(edits))));
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(prepareImport(result.file, () => 'nuevo', exportedAt).ideas[0]?.edits).toEqual(edits);
  });

  it('rechaza un clip que termina antes de empezar', () => {
    expect(parseProjectFile(fileWith({ ...edits, end: 90 }))).toMatchObject({
      ok: false,
      error: { code: 'invalid' },
    });
  });
});

describe('exportación', () => {
  it('el orden de la cola y los ajustes de exportación sobreviven a exportar e importar', () => {
    const exportSettings = {
      fps: 29.97 as const,
      width: 720 as const,
      template: '{n}_{titulo}',
      sequenceMode: 'perClip' as const,
      handles: 1,
      formats: ['edl' as const, 'srt' as const],
    };
    const file = buildProjectFile({
      project: project({ exportSettings }),
      transcript: null,
      ideas: [
        makeIdea('p1', 1, { status: 'selected', exportOrder: 1 }),
        makeIdea('p1', 2, { status: 'selected', exportOrder: 0 }),
      ],
      exportedAt,
    });
    const result = parseProjectFile(JSON.parse(JSON.stringify(file)));
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const imported = prepareImport(result.file, () => 'nuevo', exportedAt);
    expect(imported.project.exportSettings).toEqual(exportSettings);
    expect(imported.ideas.map((idea) => idea.exportOrder)).toEqual([1, 0]);
  });

  it('rechaza una tasa de cuadros que no existe', () => {
    const file = buildProjectFile({
      project: project({
        exportSettings: {
          width: 1080,
          template: '',
          sequenceMode: 'single',
          handles: 0,
          formats: [],
        },
      }),
      transcript: null,
      ideas: [],
      exportedAt,
    });
    const json = JSON.parse(JSON.stringify(file)) as { project: { exportSettings: object } };
    json.project.exportSettings = { ...json.project.exportSettings, fps: 27 };
    expect(parseProjectFile(json)).toMatchObject({ ok: false });
  });
});

describe('parseProjectFile', () => {
  const valid = () =>
    buildProjectFile({ project: project(), transcript: null, ideas: [makeIdea('p1')], exportedAt });

  it('rechaza lo que no es un archivo de Tijo', () => {
    for (const bad of [null, undefined, 42, 'texto', [], {}, { format: 'otro-formato' }]) {
      expect(parseProjectFile(bad)).toEqual({ ok: false, error: { code: 'notAProjectFile' } });
    }
  });

  it('rechaza un archivo de una versión más nueva que la app, con la versión a la vista', () => {
    const result = parseProjectFile({ ...valid(), schemaVersion: PROJECT_FILE_VERSION + 1 });
    expect(result).toEqual({
      ok: false,
      error: { code: 'newerVersion', fileVersion: PROJECT_FILE_VERSION + 1 },
    });
  });

  it('explica qué campo falla', () => {
    const broken = { ...valid(), project: { ...valid().project, name: '' } };
    const result = parseProjectFile(broken);
    expect(result.ok).toBe(false);
    if (!result.ok && result.error.code === 'invalid') {
      expect(result.error.issues.join(' ')).toContain('project.name');
    } else {
      throw new Error('se esperaba un error "invalid"');
    }
  });

  it.each([
    [
      'puntaje fuera de rango',
      (f: ReturnType<typeof valid>) => ({ ...f, ideas: [{ ...f.ideas[0], score: 150 }] }),
    ],
    [
      'tiempo negativo',
      (f: ReturnType<typeof valid>) => ({ ...f, ideas: [{ ...f.ideas[0], start: -1 }] }),
    ],
    [
      'estado inventado',
      (f: ReturnType<typeof valid>) => ({ ...f, project: { ...f.project, stage: 'volando' } }),
    ],
    ['ideas que no son una lista', (f: ReturnType<typeof valid>) => ({ ...f, ideas: 'muchas' })],
    ['falta el proyecto', (f: ReturnType<typeof valid>) => ({ ...f, project: undefined })],
  ])('rechaza: %s', (_name, mutate) => {
    const result = parseProjectFile(mutate(valid()));
    expect(result.ok).toBe(false);
  });

  it('ignora campos desconocidos en vez de guardarlos (p. ej. una clave colada)', () => {
    const withExtra = {
      ...valid(),
      apiKey: 'sk-secreta',
      project: { ...valid().project, extra: 1 },
    };
    const result = parseProjectFile(withExtra);
    expect(result.ok).toBe(true);
    if (result.ok) expect(JSON.stringify(result.file)).not.toContain('sk-secreta');
  });
});

describe('prepareImport', () => {
  it('crea identificadores nuevos para el proyecto, la transcripción y cada idea', () => {
    const file = buildProjectFile({
      project: project(),
      transcript: { projectId: 'p1', parsed: makeTranscript() },
      ideas: [makeIdea('p1', 1), makeIdea('p1', 2)],
      exportedAt,
    });
    let counter = 0;
    const prepared = prepareImport(file, () => `nuevo-${++counter}`, '2026-12-21T00:00:00.000Z');

    expect(prepared.project.id).toBe('nuevo-1');
    expect(prepared.project.updatedAt).toBe('2026-12-21T00:00:00.000Z');
    expect(prepared.project.createdAt).toBe('2026-12-20T09:00:00.000Z');
    expect(prepared.project.source).not.toHaveProperty('handleKey');
    expect(prepared.transcript?.projectId).toBe('nuevo-1');
    expect(prepared.ideas.map((i) => i.id)).toEqual(['nuevo-2', 'nuevo-3']);
    expect(prepared.ideas.every((i) => i.projectId === 'nuevo-1')).toBe(true);
  });

  it('conserva el contenido de las ideas', () => {
    const idea = makeIdea('p1', 3, { title: 'Mi idea', status: 'favorite' });
    const file = buildProjectFile({
      project: project(),
      transcript: null,
      ideas: [idea],
      exportedAt,
    });
    const prepared = prepareImport(file, () => 'x', exportedAt);
    expect(prepared.ideas[0]).toMatchObject({
      title: 'Mi idea',
      status: 'favorite',
      score: idea.score,
    });
    expect(prepared.transcript).toBeNull();
  });
});
