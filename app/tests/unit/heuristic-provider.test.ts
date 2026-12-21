import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateIdeas } from '../../src/core/ideas';
import type { Transcript } from '../../src/core/types';
import { HeuristicIdeas } from '../../src/providers/ideas/heuristic';
import type { IdeaProgress, IdeaRequest } from '../../src/providers/ideas/types';
import { makeIdea, newProjectInput, transcriptFrom } from '../helpers/builders';

const base = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../fixtures/transcript-3min.json'), 'utf8'),
) as Transcript;

/** El guion de 3 minutos repetido `times` veces, con los tiempos desplazados: un "video largo" sintético. */
function repeated(times: number): Transcript {
  const step = base.duration + 3;
  const segments = Array.from({ length: times }, (_, k) =>
    base.segments.map((s) => ({
      ...s,
      id: `${s.id}-${k}`,
      start: s.start + k * step,
      end: s.end + k * step,
      words: s.words.map((w) => ({ ...w, start: w.start + k * step, end: w.end + k * step })),
    })),
  ).flat();
  return { ...base, segments, duration: times * step };
}

const settings = newProjectInput().settings;
const request = (transcript: Transcript, extra: Partial<IdeaRequest> = {}): IdeaRequest => ({
  projectId: 'p1',
  transcript,
  settings,
  keep: [],
  count: 'auto',
  maxIdeas: 100,
  ...extra,
});

describe('HeuristicIdeas', () => {
  it('da las mismas ideas que la versión síncrona (salvo los ids)', async () => {
    const transcript = repeated(4);
    const viaProvider = await HeuristicIdeas.generate(request(transcript));
    let n = 0;
    const direct = generateIdeas(transcript, {
      projectId: 'p1',
      minLen: settings.minLen,
      maxLen: settings.maxLen,
      style: settings.style,
      count: 'auto',
      maxIdeas: 100,
      makeId: () => `d${++n}`,
    });
    const shape = (list: typeof direct) =>
      list.map(({ start, end, score, title, why, tags }) => ({
        start,
        end,
        score,
        title,
        why,
        tags,
      }));
    expect(viaProvider.length).toBeGreaterThan(3);
    expect(shape(viaProvider)).toEqual(shape(direct));
  });

  it('informa del progreso en orden creciente, por etapas, y termina en "done" con 1', async () => {
    const events: IdeaProgress[] = [];
    await HeuristicIdeas.generate(request(repeated(6), { onProgress: (p) => events.push(p) }));
    const order = ['segmenting', 'scoring', 'selecting', 'done'];
    expect(events.at(0)?.stage).toBe('segmenting');
    expect(events.at(-1)).toEqual({ fraction: 1, stage: 'done' });
    for (let i = 1; i < events.length; i += 1) {
      expect(events[i]?.fraction ?? 0).toBeGreaterThanOrEqual(events[i - 1]?.fraction ?? 1);
      expect(order.indexOf(events[i]?.stage ?? '')).toBeGreaterThanOrEqual(
        order.indexOf(events[i - 1]?.stage ?? ''),
      );
    }
  });

  it('cede el hilo mientras puntúa: con un video largo hay varias tandas, no una sola', async () => {
    const scoring: number[] = [];
    await HeuristicIdeas.generate(
      request(repeated(12), {
        onProgress: (p) => {
          if (p.stage === 'scoring') scoring.push(p.fraction);
        },
      }),
    );
    expect(scoring.length).toBeGreaterThan(2);
  });

  it('se puede cancelar a mitad de la puntuación', async () => {
    const controller = new AbortController();
    let scoringEvents = 0;
    const pending = HeuristicIdeas.generate(
      request(repeated(12), {
        signal: controller.signal,
        onProgress: (p) => {
          scoringEvents += p.stage === 'scoring' ? 1 : 0;
          if (scoringEvents === 1) controller.abort();
        },
      }),
    );
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(scoringEvents).toBe(1);
  });

  it('con la señal ya cancelada no hace nada', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      HeuristicIdeas.generate(request(repeated(1), { signal: controller.signal })),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('no repite lo que ya existe: evita los tramos de las ideas que se conservan', async () => {
    const transcript = repeated(2);
    const first = await HeuristicIdeas.generate(request(transcript, { count: 6 }));
    const keep = first
      .slice(0, 3)
      .map((idea, i) => makeIdea('p1', i + 1, { start: idea.start, end: idea.end }));
    const more = await HeuristicIdeas.generate(request(transcript, { keep, count: 6 }));
    expect(more.length).toBeGreaterThan(0);
    for (const idea of more) {
      for (const old of keep) {
        const overlap = Math.min(idea.end, old.end) - Math.max(idea.start, old.start);
        const shortest = Math.min(idea.end - idea.start, old.end - old.start);
        expect(Math.max(0, overlap) / shortest).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('una transcripción demasiado corta devuelve una lista vacía y termina en "done"', async () => {
    const events: IdeaProgress[] = [];
    const ideas = await HeuristicIdeas.generate(
      request(transcriptFrom(['Hola']), { onProgress: (p) => events.push(p) }),
    );
    expect(ideas).toEqual([]);
    expect(events.at(-1)?.stage).toBe('done');
  });
});
