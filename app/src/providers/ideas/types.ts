// Contrato de los proveedores de ideas: reglas locales (`heuristic.ts`) o un modelo de IA (`ai.ts`, igual para todos
// los servicios). Agregar otro servicio de IA es crear su cliente en `providers/llm/`.

import type { Idea, ProjectSettings, Transcript } from '@/core/types';

export type IdeaProgress = {
  /** 0 a 1. */
  fraction: number;
  /** `asking` y `ranking` son las dos pasadas de la IA. */
  stage: 'segmenting' | 'scoring' | 'asking' | 'ranking' | 'selecting' | 'done';
  /** El proveedor de IA pidió esperar estos segundos antes de seguir. */
  waitSeconds?: number;
};

export type IdeaRequest = {
  projectId: string;
  transcript: Transcript;
  settings: ProjectSettings;
  /** Ideas que ya existen. Los tramos de las que se conservan no se vuelven a proponer. */
  keep: readonly Idea[];
  /** Cantidad aproximada deseada (base, antes de la sensibilidad). */
  count: number | 'auto';
  /** 0-4, ver `sensitivityFactor`. */
  sensitivityLevel?: number;
  maxIdeas: number;
  /** Energía relativa del audio (0-1), si se conoce. */
  energy?: (start: number, end: number) => number | null;
  signal?: AbortSignal;
  onProgress?: (progress: IdeaProgress) => void;
};

export interface IdeaProvider {
  readonly id: string;
  /** Devuelve SOLO las ideas nuevas (las de `keep` no se repiten). Se puede cancelar con `signal`. */
  generate(request: IdeaRequest): Promise<Idea[]>;
}
