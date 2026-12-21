// Contrato de los proveedores de ideas. Agregar uno nuevo (IA, Fase 7) es crear un archivo que implemente
// `IdeaProvider` y registrarlo en `index.ts`; no hay que tocar el resto.

import type { Idea, ProjectSettings, Transcript } from '@/core/types';

export type IdeaProgress = {
  /** 0 a 1. */
  fraction: number;
  stage: 'segmenting' | 'scoring' | 'selecting' | 'done';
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
