// La cola de exportación: qué ideas entran, en qué orden y con qué ajustes por defecto. Puro.

import { clipRange } from '../clip';
import { isSelected } from '../idea-actions';
import { snapFrameRate } from '../timecode';
import type { ExportSettings, FrameRate, Idea, Project } from '../types';
import { DEFAULT_TEMPLATE } from './plan';

/** Las ideas de la cola, en orden: primero las que tienen lugar asignado, luego el resto por orden de inicio. */
export function exportQueue(ideas: readonly Idea[]): Idea[] {
  return ideas
    .filter(isSelected)
    .slice()
    .sort(
      (a, b) =>
        (a.exportOrder ?? Infinity) - (b.exportOrder ?? Infinity) ||
        clipRange(a).start - clipRange(b).start ||
        a.id.localeCompare(b.id),
    );
}

/** Mueve un elemento de la lista (para subir o bajar en la cola). Devuelve una lista nueva. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = list.slice();
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item as T);
  return next;
}

/** Suma de las duraciones de los clips (segundos), sin handles. */
export const queueDuration = (ideas: readonly Idea[]): number =>
  ideas.reduce((sum, idea) => {
    const range = clipRange(idea);
    return sum + (range.end - range.start);
  }, 0);

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  width: 1080,
  template: DEFAULT_TEMPLATE,
  sequenceMode: 'single',
  handles: 0,
  formats: ['fcp7xml', 'edl', 'srt', 'json', 'csv'],
};

/** La tasa de cuadros a usar: la elegida, si no la detectada (si se reconoce), si no ninguna (hay que elegirla). */
export function chosenFrameRate(project: Pick<Project, 'source' | 'exportSettings'>): {
  fps: FrameRate | null;
  detected: FrameRate | null;
} {
  const detected = snapFrameRate(project.source.fps);
  return { fps: project.exportSettings?.fps ?? detected, detected };
}
