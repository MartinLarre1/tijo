import { describe, expect, it } from 'vitest';
import { cropRect, cropTravel, moveCrop, panCrop } from '../../src/core/crop';

const hd = { width: 1920, height: 1080 };
const center = { mode: 'center', x: 0.5, ratio: '9:16' } as const;

describe('cropRect', () => {
  it('recorta una franja vertical centrada de todo el alto', () => {
    expect(cropRect(hd, center)).toEqual({ x: 656.25, y: 0, width: 607.5, height: 1080 });
  });

  it('x es el centro del encuadre, y nunca se sale del video', () => {
    const at = (x: number) => cropRect(hd, { ...center, mode: 'manual', x });
    expect(at(0.3).x + at(0.3).width / 2).toBeCloseTo(0.3 * 1920);
    expect(at(0).x).toBe(0);
    expect(at(1).x + at(1).width).toBe(1920);
  });

  it('al cambiar de formato, el centro se mantiene', () => {
    for (const ratio of ['9:16', '4:5', '1:1'] as const) {
      const rect = cropRect(hd, { mode: 'manual', x: 0.4, ratio });
      expect(rect.x + rect.width / 2).toBeCloseTo(768);
    }
  });

  it('un video vertical llevado a cuadrado usa todo el ancho y centra en vertical', () => {
    const rect = cropRect({ width: 1080, height: 1920 }, { ...center, ratio: '1:1' });
    expect(rect).toEqual({ x: 0, y: 420, width: 1080, height: 1080 });
  });

  it('"contener" no recorta', () => {
    expect(cropRect(hd, { ...center, mode: 'contain' })).toEqual({ x: 0, y: 0, ...hd });
  });
});

describe('mover el encuadre', () => {
  it('no hay hacia dónde si el video ya tiene esa forma', () => {
    expect(cropTravel({ width: 1080, height: 1920 }, '9:16')).toBeNull();
    expect(cropTravel(hd, '9:16')?.min).toBeCloseTo(607.5 / 1920 / 2);
  });

  it('se detiene en los bordes y en el medio exacto vuelve a ser "centrado"', () => {
    expect(moveCrop(center, hd, 0).x).toBeCloseTo(0.158);
    expect(moveCrop({ ...center, mode: 'manual', x: 0.3 }, hd, 0.5)).toEqual(center);
  });

  it('arrastrar la imagen a la derecha muestra lo que hay a la izquierda', () => {
    const moved = panCrop(center, hd, 0.5);
    expect(moved.mode).toBe('manual');
    // Medio marco de 607,5 px son 303,75 px del video.
    expect(moved.x).toBeCloseTo(0.5 - 303.75 / 1920, 3);
    expect(panCrop({ ...center, mode: 'contain' }, hd, 0.5).mode).toBe('contain');
  });
});
