import { describe, expect, it } from 'vitest';
import {
  CONTEXT_SECONDS,
  HOP_SECONDS,
  WINDOW_SECONDS,
  planWindows,
  wordsInCore,
} from '@/core/whisper-windows';

describe('planWindows', () => {
  it('sin duración no hay ventanas', () => {
    expect(planWindows(0)).toEqual([]);
    expect(planWindows(Number.NaN)).toEqual([]);
  });

  it('un audio de menos de 30 s es una sola ventana que lo cubre entero', () => {
    expect(planWindows(12)).toEqual([
      { index: 0, start: 0, end: 12, coreStart: 0, coreEnd: 12, isLast: true },
    ]);
    expect(planWindows(30)).toHaveLength(1);
  });

  it('56,1 s son 3 ventanas, y la última termina donde termina el audio', () => {
    const windows = planWindows(56.145);
    expect(windows).toHaveLength(3);
    expect(windows.map((w) => w.start)).toEqual([0, 20, 40]);
    expect(windows.at(-1)?.end).toBe(56.145);
    expect(windows.map((w) => w.isLast)).toEqual([false, false, true]);
  });

  it('ninguna ventana pasa de 30 s y se pisan 10 s (5 de contexto a cada lado del corte)', () => {
    const windows = planWindows(300);
    for (const window of windows)
      expect(window.end - window.start).toBeLessThanOrEqual(WINDOW_SECONDS);
    for (let i = 1; i < windows.length; i += 1) {
      const previous = windows[i - 1];
      const current = windows[i];
      expect((previous?.end ?? 0) - (current?.start ?? 0)).toBe(2 * CONTEXT_SECONDS);
      expect((current?.start ?? 0) - (previous?.start ?? 0)).toBe(HOP_SECONDS);
    }
  });

  it('los núcleos cubren el audio entero, sin huecos ni solapes', () => {
    for (const duration of [5, 29.9, 30, 31, 56.145, 300, 310.4, 1234.5]) {
      const windows = planWindows(duration);
      expect(windows[0]?.coreStart).toBe(0);
      expect(windows.at(-1)?.coreEnd).toBe(duration);
      for (let i = 1; i < windows.length; i += 1) {
        expect(windows[i]?.coreStart).toBe(windows[i - 1]?.coreEnd);
      }
    }
  });

  it('el contexto de cada ventana es de al menos 5 s a cada lado del núcleo (salvo en los extremos)', () => {
    const windows = planWindows(200);
    for (const window of windows) {
      if (window.index > 0) expect(window.coreStart - window.start).toBe(CONTEXT_SECONDS);
      if (!window.isLast) expect(window.end - window.coreEnd).toBe(CONTEXT_SECONDS);
    }
  });
});

describe('wordsInCore', () => {
  const window = { coreStart: 25, coreEnd: 45, isLast: false };
  const word = (start: number, end: number) => ({ text: 'x', start, end });

  it('conserva las palabras cuyo punto medio cae en el núcleo y descarta las del contexto', () => {
    const kept = wordsInCore(
      [word(10, 10.5), word(24.9, 25.3), word(30, 30.4), word(44.7, 45.3), word(50, 50.5)],
      window,
    );
    // 24,9-25,3 tiene el medio en 25,1 (dentro); 44,7-45,3 tiene el medio en 45,0 (el núcleo es abierto por la derecha).
    expect(kept.map((w) => w.start)).toEqual([24.9, 30]);
  });

  it('una palabra pertenece a UN solo núcleo: el borde derecho de uno es el izquierdo del siguiente', () => {
    const a = { coreStart: 5, coreEnd: 25, isLast: false };
    const b = { coreStart: 25, coreEnd: 45, isLast: true };
    const onTheCut = word(24.8, 25.2); // medio exactamente en 25
    expect(wordsInCore([onTheCut], a)).toHaveLength(0);
    expect(wordsInCore([onTheCut], b)).toHaveLength(1);
  });

  it('en la última ventana el borde final cuenta (para no perder la última palabra)', () => {
    const last = { coreStart: 25, coreEnd: 56, isLast: true };
    expect(wordsInCore([word(55.8, 56.2)], last)).toHaveLength(1);
    expect(wordsInCore([word(55.8, 56.2)], { ...last, isLast: false })).toHaveLength(0);
  });
});
