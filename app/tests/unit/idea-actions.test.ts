import { describe, expect, it } from 'vitest';
import {
  discard,
  isDiscarded,
  isFavorite,
  isSelected,
  restore,
  toggleFavorite,
  toggleSelected,
} from '../../src/core/idea-actions';

describe('favoritas', () => {
  it('es favorita con la marca o con el estado heredado "favorite"', () => {
    expect(isFavorite({ status: 'new' })).toBe(false);
    expect(isFavorite({ status: 'new', favorite: false })).toBe(false);
    expect(isFavorite({ status: 'new', favorite: true })).toBe(true);
    expect(isFavorite({ status: 'favorite' })).toBe(true);
    expect(isFavorite({ status: 'selected', favorite: true })).toBe(true);
  });

  it('alternar la marca no cambia el estado de la idea (puede estar en la cola de exportación)', () => {
    expect(toggleFavorite({ status: 'selected' })).toEqual({ favorite: true });
    expect(toggleFavorite({ status: 'selected', favorite: true })).toEqual({ favorite: false });
    expect(toggleFavorite({ status: 'discarded' })).toEqual({ favorite: true });
  });

  it('desmarcar una idea con el estado heredado "favorite" la devuelve a "new"', () => {
    expect(toggleFavorite({ status: 'favorite' })).toEqual({ favorite: false, status: 'new' });
  });
});

describe('cola de exportación y descartes', () => {
  it('elegir para exportar y volver a alternar', () => {
    expect(toggleSelected({ status: 'new' })).toEqual({ status: 'selected' });
    expect(toggleSelected({ status: 'selected' })).toEqual({ status: 'new' });
  });

  it('elegir para exportar una idea descartada la recupera', () => {
    expect(toggleSelected({ status: 'discarded' })).toEqual({ status: 'selected' });
  });

  it('descartar y recuperar', () => {
    expect(discard()).toEqual({ status: 'discarded' });
    expect(restore()).toEqual({ status: 'new' });
    expect(isDiscarded({ status: 'discarded' })).toBe(true);
    expect(isDiscarded({ status: 'new' })).toBe(false);
    expect(isSelected({ status: 'selected' })).toBe(true);
    expect(isSelected({ status: 'new' })).toBe(false);
  });
});
