import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { getLimits } from '../../src/plans/limits';
import { prepareTranscript, runAnalysis } from '../../src/storage/analysis';
import {
  NotFoundError,
  closeDb,
  commitIdeas,
  createProject,
  getDb,
  getProject,
  getStoredTranscript,
  listIdeas,
  replaceIdeas,
  updateIdea,
} from '../../src/storage/db';
import type { Idea, NewProjectInput } from '../../src/core/types';
import { makeIdea, newProjectInput } from '../helpers/builders';

const read = (name: string) =>
  readFileSync(resolve(import.meta.dirname, '../fixtures', name), 'utf8');
const SRT_3MIN = read('realistic.srt');
const SRT_30S = read('transcript-30s.srt');
const SRT_TINY =
  '1\n00:00:01,000 --> 00:00:03,500\nHola a todos.\n\n2\n00:00:04,000 --> 00:00:06,000\nBienvenidos.\n';

beforeEach(async () => {
  await closeDb();
  (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
});

/** Un proyecto de solo transcripción con el texto pegado (todavía sin interpretar), como lo deja "Nuevo proyecto". */
async function transcriptProject(text = SRT_3MIN) {
  const input: NewProjectInput = newProjectInput({
    name: 'Solo texto',
    source: { kind: 'transcript', fileName: 'guion.srt', size: text.length, duration: 0 },
  });
  return createProject(input, { rawTranscript: { text, format: 'srt', fileName: 'guion.srt' } });
}

/** Proyecto de transcripción ya analizado con bastantes ideas (sensibilidad máxima). */
async function analyzedProject() {
  const project = await transcriptProject();
  const result = await runAnalysis(project.id, { mode: 'replace', sensitivityLevel: 4 });
  if (result.status !== 'ok' || result.ideas.length < 5) throw new Error('hacen falta 5 ideas');
  return { project, ideas: result.ideas };
}

describe('prepareTranscript', () => {
  it('interpreta el texto sin guardar nada', async () => {
    const project = await transcriptProject(SRT_30S);
    const result = prepareTranscript(SRT_30S, 'guion.srt');
    if (!result.ok) throw new Error('no se pudo interpretar');
    expect(result.transcript.raw).toEqual({ text: SRT_30S, format: 'srt', fileName: 'guion.srt' });
    expect(result.transcript.parsed.segments).toHaveLength(8);
    expect(result.transcript.parsed.wordTimings).toBe('estimated');
    // Nada se escribió: la base sigue como estaba.
    const stored = await getStoredTranscript(project.id);
    expect(stored?.parsed).toBeUndefined();
    expect((await getProject(project.id))?.stage).toBe('created');
  });

  it('un texto sin tiempos, vacío o sin subtítulos con texto se rechaza con su motivo', () => {
    expect(prepareTranscript('Solo texto, sin tiempos.')).toEqual({
      ok: false,
      error: 'noTimings',
    });
    expect(prepareTranscript('   ')).toEqual({ ok: false, error: 'empty' });
    expect(prepareTranscript('1\n00:00:01,000 --> 00:00:02,000\n\n')).toEqual({
      ok: false,
      error: 'noCues',
    });
  });

  it('sin nombre de archivo no lo inventa', () => {
    const result = prepareTranscript(SRT_30S);
    if (!result.ok) throw new Error('no se pudo interpretar');
    expect(result.transcript.raw).not.toHaveProperty('fileName');
  });
});

describe('runAnalysis', () => {
  it('sin transcripción no hay nada que analizar', async () => {
    const project = await createProject(newProjectInput());
    expect(await runAnalysis(project.id, { mode: 'replace' })).toEqual({ status: 'noTranscript' });
  });

  it('un proyecto que no existe lanza NotFoundError', async () => {
    await expect(runAnalysis('no-existe', { mode: 'replace' })).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('con solo el texto original guardado, lo interpreta, genera ideas y guarda todo al terminar', async () => {
    const project = await transcriptProject();
    const result = await runAnalysis(project.id, { mode: 'replace' });
    if (result.status !== 'ok') throw new Error(`salió ${result.status}`);
    expect(result.ideas.length).toBeGreaterThanOrEqual(3);
    expect(result.added).toBe(result.ideas.length);
    const stored = await getStoredTranscript(project.id);
    expect(stored?.parsed?.segments.length).toBeGreaterThan(0);
    expect(stored?.raw?.text).toBe(SRT_3MIN); // el original se conserva
    expect(await listIdeas(project.id)).toHaveLength(result.ideas.length);
    const updated = await getProject(project.id);
    expect(updated?.stage).toBe('ideated');
    expect(updated?.source.duration).toBe(stored?.parsed?.duration); // solo transcripción: dura lo que ella
    for (const idea of result.ideas) {
      expect(idea.projectId).toBe(project.id);
      expect(idea.origin).toBe('heuristic');
    }
  });

  it('un texto guardado que no se puede interpretar devuelve el motivo y no toca nada', async () => {
    const project = await createProject(newProjectInput(), {
      rawTranscript: { text: 'sin tiempos', format: 'txt' },
    });
    expect(await runAnalysis(project.id, { mode: 'replace' })).toEqual({ status: 'noTimings' });
    expect(await listIdeas(project.id)).toEqual([]);
    expect((await getStoredTranscript(project.id))?.parsed).toBeUndefined();
  });

  it('informa del progreso y termina en "done"', async () => {
    const project = await transcriptProject();
    const stages: string[] = [];
    await runAnalysis(project.id, {
      mode: 'replace',
      onProgress: (p) => stages.push(`${p.stage}:${p.fraction}`),
    });
    expect(stages.at(-1)).toBe('done:1');
    expect(new Set(stages).size).toBe(stages.length);
  });

  it('cancelar a mitad lanza AbortError y no escribe NADA (ni transcripción ni ideas)', async () => {
    const project = await transcriptProject();
    const controller = new AbortController();
    await expect(
      runAnalysis(project.id, {
        mode: 'replace',
        signal: controller.signal,
        onProgress: (p) => {
          if (p.stage === 'scoring') controller.abort();
        },
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(await listIdeas(project.id)).toEqual([]);
    expect((await getStoredTranscript(project.id))?.parsed).toBeUndefined();
    expect((await getProject(project.id))?.stage).toBe('created');
  });
});

describe('runAnalysis: volver a analizar conserva el trabajo de la persona', () => {
  it('"replace" reemplaza solo las que nadie tocó y mantiene favoritas, elegidas, descartadas y renombradas', async () => {
    const { project, ideas } = await analyzedProject();
    const [a, b, c, d] = ideas;
    if (!a || !b || !c || !d) throw new Error('hacen falta 4 ideas');
    await updateIdea(a.id, { favorite: true });
    await updateIdea(b.id, { status: 'selected' });
    await updateIdea(c.id, { status: 'discarded' });
    await updateIdea(d.id, { title: 'Mi título' }); // renombrada: cuenta como tocada

    const result = await runAnalysis(project.id, { mode: 'replace', sensitivityLevel: 4 });
    if (result.status !== 'ok') throw new Error('falló');
    const byId = new Map(result.ideas.map((idea) => [idea.id, idea]));
    expect(byId.get(a.id)?.favorite).toBe(true);
    expect(byId.get(b.id)?.status).toBe('selected');
    expect(byId.get(c.id)?.status).toBe('discarded');
    expect(byId.get(d.id)?.title).toBe('Mi título');
    // Lo nuevo no se solapa con lo conservado.
    const touched = [a, b, c, d].map((idea) => idea.id);
    for (const fresh of result.ideas.filter((idea) => !touched.includes(idea.id))) {
      for (const old of [a, b, c, d]) {
        const overlap = Math.min(fresh.end, old.end) - Math.max(fresh.start, old.start);
        const shortest = Math.min(fresh.end - fresh.start, old.end - old.start);
        expect(Math.max(0, overlap) / shortest).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('con menos sensibilidad quita solo las sin tocar sobrantes, nunca las conservadas', async () => {
    const { project, ideas } = await analyzedProject();
    const touched = ideas.slice(0, 4);
    await updateIdea(touched[0]?.id ?? '', { favorite: true });
    await updateIdea(touched[1]?.id ?? '', { status: 'selected' });
    await updateIdea(touched[2]?.id ?? '', { status: 'discarded' });
    await updateIdea(touched[3]?.id ?? '', { title: 'Renombrada' });
    const result = await runAnalysis(project.id, { mode: 'replace', sensitivityLevel: 0 });
    if (result.status !== 'ok') throw new Error('falló');
    const ids = result.ideas.map((idea) => idea.id);
    for (const idea of touched) expect(ids).toContain(idea.id);
    expect(await listIdeas(project.id)).toHaveLength(result.ideas.length);
  });

  it('"more" conserva TODAS las ideas y añade otras que no se solapan', async () => {
    const { project, ideas } = await analyzedProject();
    const result = await runAnalysis(project.id, { mode: 'more' });
    if (result.status !== 'ok') throw new Error('falló');
    const ids = result.ideas.map((idea) => idea.id);
    for (const idea of ideas) expect(ids).toContain(idea.id);
    expect(result.ideas.length).toBe(ideas.length + result.added);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('no pasa del tope de ideas por proyecto del plan', async () => {
    const project = await transcriptProject();
    const { maxIdeasPerProject } = getLimits();
    const full = Array.from({ length: maxIdeasPerProject }, (_, i) =>
      makeIdea(project.id, i + 1, { start: 1000 + i * 100, end: 1040 + i * 100, origin: 'manual' }),
    );
    await replaceIdeas(project.id, full);
    const result = await runAnalysis(project.id, { mode: 'more' });
    if (result.status !== 'ok') throw new Error('falló');
    expect(result.added).toBe(0);
    expect(result.ideas).toHaveLength(maxIdeasPerProject);
  });
});

describe('runAnalysis con una transcripción nueva (reemplazo)', () => {
  const replacement = (text: string, fileName = 'otra.srt') => {
    const prepared = prepareTranscript(text, fileName);
    if (!prepared.ok) throw new Error('no se pudo interpretar');
    return prepared.transcript;
  };

  it('guarda la transcripción nueva y las ideas nuevas juntas, y descarta TODAS las anteriores', async () => {
    const { project, ideas } = await analyzedProject();
    await updateIdea(ideas[0]?.id ?? '', { favorite: true }); // ni una favorita sobrevive: eran de otro texto
    const result = await runAnalysis(project.id, {
      mode: 'replace',
      replaceTranscript: replacement(SRT_30S),
    });
    if (result.status !== 'ok') throw new Error('falló');
    expect(result.ideas.length).toBeGreaterThanOrEqual(1);
    const oldIds = new Set(ideas.map((idea) => idea.id));
    expect(result.ideas.every((idea) => !oldIds.has(idea.id))).toBe(true);
    expect(await listIdeas(project.id)).toHaveLength(result.ideas.length);

    const stored = await getStoredTranscript(project.id);
    expect(stored?.raw?.text).toBe(SRT_30S);
    expect(stored?.raw?.fileName).toBe('otra.srt');
    expect(stored?.parsed?.segments).toHaveLength(8);
    expect((await getProject(project.id))?.source.duration).toBe(stored?.parsed?.duration);
  });

  it('en un proyecto con video NO cambia la duración del video', async () => {
    const project = await createProject(newProjectInput());
    await runAnalysis(project.id, { mode: 'replace', replaceTranscript: replacement(SRT_30S) });
    expect((await getProject(project.id))?.source.duration).toBe(4324);
  });

  it('CANCELAR no cambia nada: ni la transcripción, ni las ideas, ni el proyecto', async () => {
    const { project, ideas } = await analyzedProject();
    await updateIdea(ideas[0]?.id ?? '', { favorite: true });
    const before = {
      stored: await getStoredTranscript(project.id),
      ideas: await listIdeas(project.id),
      project: await getProject(project.id),
    };

    const controller = new AbortController();
    await expect(
      runAnalysis(project.id, {
        mode: 'replace',
        replaceTranscript: replacement(SRT_30S),
        signal: controller.signal,
        onProgress: (p) => {
          if (p.stage === 'scoring') controller.abort();
        },
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    expect(await getStoredTranscript(project.id)).toEqual(before.stored);
    expect(await listIdeas(project.id)).toEqual(before.ideas);
    expect(await getProject(project.id)).toEqual(before.project);
  });

  it('una transcripción sin ideas posibles igual se guarda, queda "transcribed" y sin ideas', async () => {
    const { project } = await analyzedProject();
    const result = await runAnalysis(project.id, {
      mode: 'replace',
      replaceTranscript: replacement(SRT_TINY),
    });
    if (result.status !== 'ok') throw new Error('falló');
    expect(result.ideas).toEqual([]);
    expect(await listIdeas(project.id)).toEqual([]);
    expect((await getStoredTranscript(project.id))?.parsed?.segments).toHaveLength(2);
    expect((await getProject(project.id))?.stage).toBe('transcribed');
  });
});

describe('runAnalysis: lo que la persona hace MIENTRAS corre el análisis no se pierde', () => {
  /** Ejecuta el análisis y, en su primer aviso de progreso, hace `whileRunning` (como si la persona actuara). */
  async function runWhile(
    projectId: string,
    options: Parameters<typeof runAnalysis>[1],
    whileRunning: () => Promise<unknown>,
  ) {
    let pending: Promise<unknown> | undefined;
    const result = await runAnalysis(projectId, {
      ...options,
      onProgress: (progress) => {
        if (!pending) pending = whileRunning();
        options.onProgress?.(progress);
      },
    });
    await pending;
    return result;
  }

  it('una idea sin tocar que se marca como favorita durante el reanálisis sigue ahí, como favorita', async () => {
    const { project, ideas } = await analyzedProject();
    const target = ideas[2];
    if (!target) throw new Error('falta la idea');
    const result = await runWhile(project.id, { mode: 'replace', sensitivityLevel: 4 }, () =>
      updateIdea(target.id, { favorite: true }),
    );
    if (result.status !== 'ok') throw new Error('falló');
    const stored = (await listIdeas(project.id)).find((idea) => idea.id === target.id);
    expect(stored?.favorite).toBe(true);
    expect(result.ideas.find((idea) => idea.id === target.id)?.favorite).toBe(true);
  });

  it('un cambio sobre una idea que ya se conservaba (renombrarla) no lo pisa una copia vieja', async () => {
    const { project, ideas } = await analyzedProject();
    const target = ideas[1];
    if (!target) throw new Error('falta la idea');
    await updateIdea(target.id, { favorite: true }); // ya tocada: entra en `keep` al empezar
    const result = await runWhile(project.id, { mode: 'replace', sensitivityLevel: 4 }, () =>
      updateIdea(target.id, { title: 'Nombre nuevo' }),
    );
    if (result.status !== 'ok') throw new Error('falló');
    const stored = (await listIdeas(project.id)).find((idea) => idea.id === target.id);
    expect(stored?.title).toBe('Nombre nuevo');
    expect(stored?.favorite).toBe(true);
  });

  it('lo nuevo que choca con una idea tocada durante el análisis se descarta (no quedan ideas encimadas)', async () => {
    const { project, ideas } = await analyzedProject();
    const result = await runWhile(
      project.id,
      { mode: 'replace', sensitivityLevel: 4 },
      async () => {
        // La persona marca como favoritas TODAS las que había: ninguna se reemplaza.
        await Promise.all(ideas.map((idea) => updateIdea(idea.id, { favorite: true })));
      },
    );
    if (result.status !== 'ok') throw new Error('falló');
    const final = await listIdeas(project.id);
    for (const idea of ideas) expect(final.map((i) => i.id)).toContain(idea.id);
    for (const [i, a] of final.entries()) {
      for (const b of final.slice(i + 1)) {
        const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
        const shortest = Math.min(a.end - a.start, b.end - b.start);
        expect(Math.max(0, overlap) / shortest).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('"more": una idea que aparece en la base mientras corre (otra pestaña) se conserva', async () => {
    const { project } = await analyzedProject();
    const added = makeIdea(project.id, 99, { start: 5000, end: 5040, origin: 'manual' });
    const result = await runWhile(project.id, { mode: 'more' }, async () => {
      await (await getDb()).put('ideas', added);
    });
    if (result.status !== 'ok') throw new Error('falló');
    expect((await listIdeas(project.id)).map((idea) => idea.id)).toContain(added.id);
  });
});

describe('commitIdeas', () => {
  const ideaIds = (list: Idea[]) => list.map((idea) => idea.id).sort();

  it('recibe las ideas de la base en este momento, y deja lo que devuelve', async () => {
    const project = await createProject(newProjectInput());
    const first = makeIdea(project.id, 1);
    await replaceIdeas(project.id, [first]);
    const seen = await commitIdeas(project.id, {
      merge: (current) => ({
        ideas: [...current, makeIdea(project.id, 2)],
        result: ideaIds(current),
      }),
    });
    expect(seen).toEqual([first.id]);
    expect(await listIdeas(project.id)).toHaveLength(2);
  });

  it('si el proyecto no existe, lanza NotFoundError y no escribe nada', async () => {
    await expect(
      commitIdeas('no-existe', { merge: () => ({ ideas: [makeIdea('no-existe', 1)], result: 0 }) }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await listIdeas('no-existe')).toEqual([]);
  });

  it('si la función lanza un error, no se escribe nada (todo o nada)', async () => {
    const project = await createProject(newProjectInput());
    const existing = makeIdea(project.id, 1);
    await replaceIdeas(project.id, [existing]);
    await expect(
      commitIdeas(project.id, {
        transcript: {
          raw: { text: 'x', format: 'srt' },
          parsed: { language: 'es', duration: 1, segments: [], provider: 'p', createdAt: 'c' },
        },
        merge: () => {
          throw new Error('falló a media transacción');
        },
      }),
    ).rejects.toThrow('falló a media transacción');
    expect(await listIdeas(project.id)).toEqual([existing]);
    expect(await getStoredTranscript(project.id)).toBeUndefined();
  });
});

describe('updateIdea', () => {
  it('cambia solo lo pedido y persiste', async () => {
    const project = await createProject(newProjectInput());
    const idea = makeIdea(project.id, 1);
    await replaceIdeas(project.id, [idea]);
    const updated = await updateIdea(idea.id, { favorite: true, title: 'Nuevo título' });
    expect(updated).toMatchObject({
      id: idea.id,
      favorite: true,
      title: 'Nuevo título',
      score: idea.score,
    });
    expect((await listIdeas(project.id))[0]).toEqual(updated);
  });

  it('una idea que no existe lanza NotFoundError', async () => {
    await expect(updateIdea('no-existe', { favorite: true })).rejects.toBeInstanceOf(NotFoundError);
  });
});
