import { newId } from '@/core/id';
import { finishIdeas, planIdeas } from '@/core/ideas';
import { scoreCandidate, type ScoredCandidate } from '@/core/score';
import type { Idea } from '@/core/types';
import type { IdeaProvider, IdeaRequest } from './types';

/** Cede el hilo para que la pantalla pueda repintarse y atender un clic en "Cancelar". */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Cuánto trabajo seguido se permite antes de ceder el hilo (ms). Por debajo de un cuadro largo. */
const SLICE_MS = 25;

function throwIfAborted(signal: AbortSignal | undefined) {
  if (signal?.aborted) throw new DOMException('Análisis cancelado', 'AbortError');
}

/**
 * Ideas por reglas: no usa red ni IA; todo ocurre en el navegador. Puntuar un video largo cuesta ~0,8 s por
 * hora de transcripción, así que se hace por tandas cortas cediendo el hilo, con progreso real y cancelable.
 */
export const HeuristicIdeas: IdeaProvider = {
  id: 'heuristic',
  async generate(request: IdeaRequest): Promise<Idea[]> {
    const { signal, onProgress } = request;
    throwIfAborted(signal);
    onProgress?.({ fraction: 0.05, stage: 'segmenting' });
    await tick();
    throwIfAborted(signal);

    const plan = planIdeas(request.transcript, {
      projectId: request.projectId,
      minLen: request.settings.minLen,
      maxLen: request.settings.maxLen,
      style: request.settings.style,
      count: request.count,
      sensitivityLevel: request.sensitivityLevel,
      maxIdeas: request.maxIdeas,
      makeId: newId,
      energy: request.energy,
      exclude: request.keep.map((idea) => ({
        start: idea.edits?.start ?? idea.start,
        end: idea.edits?.end ?? idea.end,
      })),
    });
    if (!plan) {
      onProgress?.({ fraction: 1, stage: 'done' });
      return [];
    }

    const scored: ScoredCandidate[] = [];
    const total = plan.candidates.length;
    let next = 0;
    while (next < total) {
      const sliceStart = performance.now();
      while (next < total && performance.now() - sliceStart < SLICE_MS) {
        const candidate = plan.candidates[next];
        if (candidate) scored.push(scoreCandidate(candidate, plan.context));
        next += 1;
      }
      onProgress?.({ fraction: 0.1 + 0.8 * (next / total), stage: 'scoring' });
      await tick();
      throwIfAborted(signal);
    }

    onProgress?.({ fraction: 0.95, stage: 'selecting' });
    const ideas = finishIdeas(plan, scored);
    onProgress?.({ fraction: 1, stage: 'done' });
    return ideas;
  },
};
