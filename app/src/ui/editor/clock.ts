import { createStore, type StoreApi } from 'zustand/vanilla';

/**
 * El instante que muestra el editor. Va en un almacén propio, y no en el estado de la página, porque cambia en cada
 * cuadro: solo se repinta lo que lo lee (el cabezal, el subtítulo, la palabra actual).
 */
export type ClockState = { time: number; playing: boolean };
export type EditorClock = StoreApi<ClockState>;

export const createClock = (time: number): EditorClock =>
  createStore<ClockState>(() => ({ time, playing: false }));
