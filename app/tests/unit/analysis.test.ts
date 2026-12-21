import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { getLimits } from '../../src/plans/limits';
import { runAnalysis, importTranscriptText } from '../../src/storage/analysis';
import {
  NotFoundError,
  closeDb,
  createProject,
  getProject,
  getStoredTranscript,
  listIdeas,
  replaceIdeas,
  updateIdea,
} from '../../src/storage/db';
import type { NewProjectInput } from '../../src/core/types';
import { makeIdea, newProjectInput } from '../helpers/builders';

const read = (name: string) =>
  readFileSync(resolve(import.meta.dirname, '../fixtures', name), 'utf8');
const SRT_3MIN = read('realistic.srt');
const SRT_30S = read('transcript-30s.srt');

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

describe('importTranscriptText', () => {
  it('interpreta el texto, lo guarda junto al original y pasa a la etapa "transcribed"', async () => {
    const project = await transcriptProject(SRT_30S);
    const result = await importTranscriptText(project.id, SRT_30S, 'guion.srt');
    expect(result.ok).toBe(true);
    const stored = await getStoredTranscript(project.id);
    expect(stored?.raw?.text).toBe(SRT_30S);
    expect(stored?.raw?.format).toBe('srt');
    expect(stored?.raw?.fileName).toBe('guion.srt');
    expect(stored?.parsed?.segments.length).toBeGreaterThan(0);
    expect(stored?.parsed?.wordTimings).toBe('estimated');
    expect((await getProject(project.id))?.stage).toBe('transcribed');
  });

  it('en un proyecto de solo transcripción, la duración pasa a ser la de la transcripción', async () => {
    const project = await transcriptProject();
    const result = await importTranscriptText(project.id, SRT_3MIN);
    if (!result.ok) throw new Error('no se pudo interpretar');
    const updated = await getProject(project.id);
    expect(updated?.source.duration).toBe(result.transcript.duration);
    expect(updated?.source.duration).toBeGreaterThan(200);
  });

  it('en un proyecto con video NO cambia la duración del video', async () => {
    const project = await createProject(newProjectInput());
    await importTranscriptText(project.id, SRT_30S);
    expect((await getProject(project.id))?.source.duration).toBe(4324);
  });

  it('un texto sin tiempos no se guarda y devuelve el motivo', async () => {
    const project = await createProject(newProjectInput());
    expect(await importTranscriptText(project.id, 'Solo texto, sin tiempos.')).toEqual({
      ok: false,
      error: 'noTimings',
    });
    expect(await importTranscriptText(project.id, '   ')).toEqual({ ok: false, error: 'empty' });
    expect(await getStoredTranscript(project.id)).toBeUndefined();
    expect((await getProject(project.id))?.stage).toBe('created');
  });

  it('una transcripción nueva borra las ideas que se generaron con la anterior', async () => {
    const project = await createProject(newProjectInput());
    await replaceIdeas(project.id, [makeIdea(project.id, 1)]);
    await importTranscriptText(project.id, SRT_30S);
    expect(await listIdeas(project.id)).toEqual([]);
  });

  it('un proyecto que no existe lanza NotFoundError', async () => {
    await expect(importTranscriptText('no-existe', SRT_30S)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('runAnalysis', () => {
  it('sin transcripción no hay nada que analizar', async () => {
    const project = await createProject(newProjectInput());
    expect(await runAnalysis(project.id, { mode: 'replace' })).toEqual({ status: 'noTranscript' });
  });

  it('con solo el texto original guardado, lo interpreta y genera las ideas', async () => {
    const project = await transcriptProject();
    const result = await runAnalysis(project.id, { mode: 'replace' });
    if (result.status !== 'ok') throw new Error(`salió ${result.status}`);
    expect(result.ideas.length).toBeGreaterThanOrEqual(3);
    expect(result.added).toBe(result.ideas.length);
    const stored = await getStoredTranscript(project.id);
    expect(stored?.parsed).toBeDefined();
    expect(await listIdeas(project.id)).toHaveLength(result.ideas.length);
    expect((await getProject(project.id))?.stage).toBe('ideated');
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

  it('cancelar a mitad lanza AbortError y deja las ideas como estaban', async () => {
    const project = await transcriptProject();
    await runAnalysis(project.id, { mode: 'replace' });
    const before = await listIdeas(project.id);
    const controller = new AbortController();
    const pending = runAnalysis(project.id, {
      mode: 'replace',
      sensitivityLevel: 4,
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(await listIdeas(project.id)).toEqual(before);
  });

  describe('volver a analizar conserva el trabajo de la persona', () => {
    async function prepared() {
      const project = await transcriptProject();
      const first = await runAnalysis(project.id, { mode: 'replace', sensitivityLevel: 4 });
      if (first.status !== 'ok') throw new Error('sin ideas');
      const [a, b, c, d] = first.ideas;
      if (!a || !b || !c || !d) throw new Error('hacen falta al menos 4 ideas');
      await updateIdea(a.id, { favorite: true });
      await updateIdea(b.id, { status: 'selected' });
      await updateIdea(c.id, { status: 'discarded' });
      await updateIdea(d.id, { title: 'Mi título' }); // renombrada: cuenta como tocada
      return { project, first: first.ideas, a, b, c, d };
    }

    it('"replace" reemplaza solo las que nadie tocó y mantiene favoritas, elegidas, descartadas y renombradas', async () => {
      const { project, a, b, c, d } = await prepared();
      const result = await runAnalysis(project.id, { mode: 'replace', sensitivityLevel: 4 });
      if (result.status !== 'ok') throw new Error('falló');
      const ids = result.ideas.map((i) => i.id);
      expect(ids).toContain(a.id);
      expect(ids).toContain(b.id);
      expect(ids).toContain(c.id);
      expect(ids).toContain(d.id);
      const kept = result.ideas.filter((i) => [a.id, b.id, c.id, d.id].includes(i.id));
      expect(kept.find((i) => i.id === a.id)?.favorite).toBe(true);
      expect(kept.find((i) => i.id === b.id)?.status).toBe('selected');
      expect(kept.find((i) => i.id === c.id)?.status).toBe('discarded');
      expect(kept.find((i) => i.id === d.id)?.title).toBe('Mi título');
      // Lo nuevo no se solapa con lo conservado.
      for (const fresh of result.ideas.filter((i) => ![a.id, b.id, c.id, d.id].includes(i.id))) {
        for (const old of kept) {
          const overlap = Math.min(fresh.end, old.end) - Math.max(fresh.start, old.start);
          const shortest = Math.min(fresh.end - fresh.start, old.end - old.start);
          expect(overlap / shortest).toBeLessThanOrEqual(0.5);
        }
      }
    });

    it('con menos sensibilidad quita solo las sin tocar sobrantes, nunca las conservadas', async () => {
      const { project, a, b, c, d } = await prepared();
      const result = await runAnalysis(project.id, { mode: 'replace', sensitivityLevel: 0 });
      if (result.status !== 'ok') throw new Error('falló');
      const ids = result.ideas.map((i) => i.id);
      for (const keep of [a.id, b.id, c.id, d.id]) expect(ids).toContain(keep);
      expect(await listIdeas(project.id)).toHaveLength(result.ideas.length);
    });

    it('"more" conserva TODAS las ideas y añade otras que no se solapan', async () => {
      const { project, first } = await prepared();
      const result = await runAnalysis(project.id, { mode: 'more' });
      if (result.status !== 'ok') throw new Error('falló');
      const ids = result.ideas.map((i) => i.id);
      for (const idea of first) expect(ids).toContain(idea.id);
      expect(result.ideas.length).toBe(first.length + result.added);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('no pasa del tope de ideas por proyecto del plan', async () => {
      const project = await transcriptProject();
      const { maxIdeasPerProject } = getLimits();
      const full = Array.from({ length: maxIdeasPerProject }, (_, i) =>
        makeIdea(project.id, i + 1, {
          start: 1000 + i * 100,
          end: 1040 + i * 100,
          origin: 'manual',
        }),
      );
      await replaceIdeas(project.id, full);
      const result = await runAnalysis(project.id, { mode: 'more' });
      if (result.status !== 'ok') throw new Error('falló');
      expect(result.added).toBe(0);
      expect(result.ideas).toHaveLength(maxIdeasPerProject);
    });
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
