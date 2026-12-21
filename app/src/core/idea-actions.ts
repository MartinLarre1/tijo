// Reglas de qué le pasa a una idea cuando la persona actúa sobre ella. Puras: devuelven el cambio
// (`IdeaPatch`) y la capa de almacenamiento lo aplica.
//
// Modelo: `status` dice dónde está la idea en el flujo (nueva, en la cola de exportación, descartada) y
// `favorite` es una marca aparte, así una idea puede ser favorita Y estar en la cola. El estado 'favorite'
// (de la primera versión del formato) se sigue leyendo como favorita, pero ya no se escribe.

import type { Idea } from './types';

export type IdeaPatch = Partial<Pick<Idea, 'title' | 'status' | 'favorite' | 'edits'>>;

export const isFavorite = (idea: Pick<Idea, 'favorite' | 'status'>): boolean =>
  idea.favorite === true || idea.status === 'favorite';

export const isDiscarded = (idea: Pick<Idea, 'status'>): boolean => idea.status === 'discarded';

export const isSelected = (idea: Pick<Idea, 'status'>): boolean => idea.status === 'selected';

/** Marca o desmarca como favorita. Una idea con el estado heredado 'favorite' vuelve a 'new' al desmarcarla. */
export function toggleFavorite(idea: Pick<Idea, 'favorite' | 'status'>): IdeaPatch {
  const next = !isFavorite(idea);
  return idea.status === 'favorite' ? { favorite: next, status: 'new' } : { favorite: next };
}

/** Pone la idea en la cola de exportación o la saca de ella. Elegirla para exportar la saca de descartadas. */
export function toggleSelected(idea: Pick<Idea, 'status'>): IdeaPatch {
  return { status: isSelected(idea) ? 'new' : 'selected' };
}

export const discard = (): IdeaPatch => ({ status: 'discarded' });

/** Recupera una idea descartada. */
export const restore = (): IdeaPatch => ({ status: 'new' });
