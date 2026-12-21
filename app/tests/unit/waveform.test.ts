import { describe, expect, it } from 'vitest';
import { blocksForRange, peaks, stitchBlocks, waveformPath } from '../../src/core/waveform';

const RATE = 100;
const meta = { duration: 700, blockSeconds: 300, overlapSeconds: 2 };
/** Cada muestra vale el segundo en que cae, así se nota si algo queda corrido. */
const readBlock = (block: { start: number; end: number }) =>
  Int16Array.from({ length: Math.round((block.end - block.start) * RATE) }, (_, i) =>
    Math.floor(block.start + i / RATE + 1e-6),
  );

describe('audio guardado por bloques', () => {
  it('pide solo los bloques que hacen falta', () => {
    const indices = (start: number, end: number) =>
      blocksForRange(meta, { start, end }).map((block) => block.index);
    expect(indices(10, 50)).toEqual([0]);
    expect(indices(290, 310)).toEqual([0, 1]);
    expect(indices(300, 320)).toEqual([1]);
    expect(indices(0, 700)).toEqual([0, 1, 2]);
  });

  it('une dos bloques en el corte sin repetir ni saltarse el solape', () => {
    const range = { start: 295, end: 305 };
    const parts = blocksForRange(meta, range).map((block) => ({ block, pcm: readBlock(block) }));
    const region = stitchBlocks(range, parts, RATE);
    expect(region.pcm).toHaveLength(10 * RATE);
    region.pcm.forEach((value, i) => expect(value).toBe(Math.floor(295 + i / RATE + 1e-6)));
  });

  it('un bloque que falta queda en silencio', () => {
    const range = { start: 295, end: 305 };
    const [first] = blocksForRange(meta, range);
    if (!first) throw new Error('sin bloque');
    const region = stitchBlocks(range, [{ block: first, pcm: readBlock(first) }], RATE);
    expect(region.pcm[0]).toBe(295);
    expect(region.pcm[region.pcm.length - 1]).toBe(0);
  });
});

describe('onda', () => {
  // 1 s de silencio y 1 s a medio volumen, desde el segundo 10.
  const pcm = new Int16Array(200).map((_, i) => (i < 100 ? 0 : i % 2 ? 16384 : -16384));
  const region = { start: 10, sampleRate: RATE, pcm };

  it('saca el pico de cada columna y deja en cero lo que está fuera del tramo leído', () => {
    expect([...peaks(region, { start: 10, end: 12 }, 4)]).toEqual([0, 0, 0.5, 0.5]);
    expect([...peaks(region, { start: 9, end: 13 }, 4)]).toEqual([0, 0, 0.5, 0]);
  });

  it('el trazo llena el alto con lo más fuerte y no amplía el ruido de fondo', () => {
    expect(waveformPath(Float32Array.of(0, 0.5))).toBe('M0,49.5L1,2.0L1,98.0L0,50.5Z');
    expect(waveformPath(Float32Array.of(0.001))).toBe('M0,49.0L0,51.0Z');
    expect(waveformPath(new Float32Array(0))).toBe('');
  });
});
