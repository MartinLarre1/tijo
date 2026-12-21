import { describe, expect, it } from 'vitest';
import { BLOCK_OVERLAP_SECONDS, BLOCK_SECONDS, planBlocks } from '@/core/audio-blocks';

describe('planBlocks', () => {
  it('sin duración no hay bloques', () => {
    expect(planBlocks(0)).toEqual([]);
    expect(planBlocks(-5)).toEqual([]);
    expect(planBlocks(Number.NaN)).toEqual([]);
  });

  it('un video corto es un solo bloque, sin margen más allá de sus extremos', () => {
    expect(planBlocks(60)).toEqual([{ index: 0, coreStart: 0, coreEnd: 60, start: 0, end: 60 }]);
  });

  it('un video de justo 5 minutos es un solo bloque', () => {
    expect(planBlocks(300)).toHaveLength(1);
  });

  it('un resto corto (menos de 10 s) se pega al último bloque en vez de crear uno nuevo', () => {
    const blocks = planBlocks(305);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.coreEnd).toBe(305);
    expect(planBlocks(311)).toHaveLength(2);
  });

  it('los núcleos cubren el video entero sin huecos ni solapes', () => {
    for (const duration of [310, 600, 653.4, 3600, 7231]) {
      const blocks = planBlocks(duration);
      expect(blocks[0]?.coreStart).toBe(0);
      expect(blocks.at(-1)?.coreEnd).toBe(duration);
      for (let i = 1; i < blocks.length; i += 1) {
        expect(blocks[i]?.coreStart).toBe(blocks[i - 1]?.coreEnd);
      }
    }
  });

  it('dos bloques seguidos comparten 2 segundos de audio (1 s a cada lado del corte)', () => {
    const [first, second] = planBlocks(650);
    expect(first && second).toBeTruthy();
    if (!first || !second) return;
    expect(first.end - first.coreEnd).toBe(BLOCK_OVERLAP_SECONDS / 2);
    expect(second.coreStart - second.start).toBe(BLOCK_OVERLAP_SECONDS / 2);
    expect(first.end - second.start).toBe(BLOCK_OVERLAP_SECONDS);
  });

  it('el margen nunca se sale del video', () => {
    for (const block of planBlocks(3600)) {
      expect(block.start).toBeGreaterThanOrEqual(0);
      expect(block.end).toBeLessThanOrEqual(3600);
    }
  });

  it('una hora son 12 bloques de 5 minutos y dos horas, 24', () => {
    expect(BLOCK_SECONDS).toBe(300);
    expect(planBlocks(3600)).toHaveLength(12);
    expect(planBlocks(7200)).toHaveLength(24);
  });
});
