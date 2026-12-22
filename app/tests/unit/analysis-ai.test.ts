import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LlmClient } from '../../src/providers/llm/types';
import { LlmError } from '../../src/providers/llm/errors';
import { runAnalysis, type AiDecision, type AiOptions } from '../../src/storage/analysis';
import {
  closeDb,
  createProject,
  getProject,
  listIdeas,
  saveSettings,
  updateIdea,
} from '../../src/storage/db';
import { newProjectInput } from '../helpers/builders';

const SRT = readFileSync(resolve(import.meta.dirname, '../fixtures/realistic.srt'), 'utf8');

beforeEach(async () => {
  await closeDb();
  (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
});

async function project(mode: 'ai' | 'heuristic' = 'ai', withKey = true) {
  if (withKey) await saveSettings({ ideasProvider: 'groq', apiKeys: { groq: 'gsk_x' } });
  const base = newProjectInput();
  return createProject(
    {
      ...base,
      source: { kind: 'transcript', fileName: 'a.srt', size: SRT.length, duration: 0 },
      settings: { ...base.settings, mode },
    },
    { rawTranscript: { text: SRT, format: 'srt' } },
  );
}
const GOOD = JSON.stringify({
  ideas: [
    { first: 0, last: 4, title: 'De la IA', hook: '', why: ['Porque sí'], tags: ['x'], score: 90 },
  ],
});
function ai(
  reply: () => Promise<string> = () => Promise.resolve(GOOD),
  decision: AiDecision = 'ai',
) {
  const complete = vi.fn<LlmClient['complete']>(reply);
  const confirm = vi.fn<AiOptions['confirm']>(() => decision);
  const options: AiOptions = {
    confirm,
    createClient: () => ({ complete, check: () => Promise.resolve() }),
  };
  return { complete, confirm, options };
}
const failing = (kind: 'auth' | 'server') => ai(() => Promise.reject(new LlmError(kind)));

describe('runAnalysis con IA', () => {
  it('muestra el costo antes de enviar y guarda las ideas de la IA', async () => {
    const { id } = await project();
    const { complete, confirm, options } = ai();
    const outcome = await runAnalysis(id, { mode: 'replace', ai: options });
    expect(outcome).toMatchObject({ status: 'ok', added: 1 });
    expect(outcome).not.toHaveProperty('aiProblem');
    expect(confirm.mock.calls[0]?.[0].requests).toBe(1);
    expect(confirm.mock.invocationCallOrder[0]).toBeLessThan(
      complete.mock.invocationCallOrder[0] ?? 0,
    );
    expect(await listIdeas(id)).toMatchObject([{ title: 'De la IA', origin: 'ai' }]);
  });

  it('un proyecto sin IA no pregunta ni envía nada, aunque haya clave', async () => {
    const { id } = await project('heuristic');
    const { complete, confirm, options } = ai();
    await runAnalysis(id, { mode: 'replace', ai: options });
    expect(confirm).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it('la primera vez, si la IA falla o falta la clave, usa las reglas y lo dice', async () => {
    const first = await project();
    expect(
      await runAnalysis(first.id, { mode: 'replace', ai: failing('auth').options }),
    ).toMatchObject({
      status: 'ok',
      aiProblem: { kind: 'fallback', error: 'auth' },
    });
    expect((await listIdeas(first.id)).every((idea) => idea.origin === 'heuristic')).toBe(true);
    await saveSettings({ apiKeys: {} });
    const second = await project('ai', false);
    expect(await runAnalysis(second.id, { mode: 'replace', ai: ai().options })).toMatchObject({
      aiProblem: { kind: 'fallback', error: 'noKey' },
    });
  });

  it('con ideas ya hechas, un fallo NO las reemplaza por las de las reglas', async () => {
    const { id } = await project();
    await runAnalysis(id, { mode: 'replace', ai: ai().options });
    const before = await listIdeas(id);
    await expect(
      runAnalysis(id, { mode: 'replace', ai: failing('server').options }),
    ).rejects.toMatchObject({ kind: 'server' });
    expect(await listIdeas(id)).toEqual(before);
  });

  it('elegir "reglas" usa las reglas esta vez; cancelar no cambia nada', async () => {
    const { id } = await project();
    const cancel = ai(undefined, 'cancel');
    await expect(runAnalysis(id, { mode: 'replace', ai: cancel.options })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(await listIdeas(id)).toEqual([]);
    const rules = ai(undefined, 'rules');
    await runAnalysis(id, { mode: 'replace', ai: rules.options });
    expect(rules.complete).not.toHaveBeenCalled();
    expect((await listIdeas(id)).length).toBeGreaterThan(0);
    expect((await getProject(id))?.settings.mode).toBe('ai');
  });

  it('cancelar con la pregunta abierta no se queda colgado', async () => {
    const { id } = await project();
    const abort = new AbortController();
    const pending = runAnalysis(id, {
      mode: 'replace',
      signal: abort.signal,
      ai: {
        confirm: () => {
          queueMicrotask(() => abort.abort());
          return new Promise<AiDecision>(() => undefined);
        },
      },
    });
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('cambiar de modo se guarda solo si salió bien, y conserva las renombradas', async () => {
    const { id } = await project('heuristic');
    await runAnalysis(id, { mode: 'replace' });
    await expect(
      runAnalysis(id, { mode: 'replace', ideasMode: 'ai', ai: failing('auth').options }),
    ).rejects.toBeInstanceOf(LlmError);
    expect((await getProject(id))?.settings.mode).toBe('heuristic');
    await runAnalysis(id, { mode: 'replace', ideasMode: 'ai', ai: ai().options });
    expect((await getProject(id))?.settings.mode).toBe('ai');
    const [idea] = await listIdeas(id);
    await updateIdea(idea?.id ?? '', { title: 'Mi título' });
    await runAnalysis(id, { mode: 'replace', ideasMode: 'heuristic' });
    expect((await listIdeas(id)).some((item) => item.title === 'Mi título')).toBe(true);
  });
});
