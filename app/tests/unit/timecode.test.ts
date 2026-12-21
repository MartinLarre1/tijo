import { describe, expect, it } from 'vitest';
import {
  FRAME_RATES,
  framesToSeconds,
  framesToTimecode,
  rateOf,
  secondsToFrames,
  secondsToTimecode,
  snapFrameRate,
  timecodeToFrames,
} from '../../src/core/timecode';

describe('tasas', () => {
  it('las NTSC son la base nominal con reducción', () => {
    expect(rateOf(29.97)).toEqual({ timebase: 30, ntsc: true });
    expect(rateOf(23.976)).toEqual({ timebase: 24, ntsc: true });
    expect(rateOf(59.94)).toEqual({ timebase: 60, ntsc: true });
    expect(rateOf(25)).toEqual({ timebase: 25, ntsc: false });
  });

  it('reconoce una medida aproximada y descarta una que no se parece a ninguna', () => {
    expect(snapFrameRate(29.96)).toBe(29.97);
    expect(snapFrameRate(30.01)).toBe(30);
    expect(snapFrameRate(29.970029)).toBe(29.97);
    expect(snapFrameRate(25)).toBe(25);
    expect(snapFrameRate(23.98)).toBe(23.976);
    expect(snapFrameRate(27.3)).toBeNull();
    expect(snapFrameRate(undefined)).toBeNull();
    expect(snapFrameRate(0)).toBeNull();
  });
});

describe('segundos y cuadros', () => {
  it('bordes: 0 s, 59,999 s y una hora', () => {
    for (const fps of FRAME_RATES) {
      const rate = rateOf(fps);
      expect(secondsToFrames(0, rate)).toBe(0);
      expect(framesToTimecode(0, rate)).toBe('00:00:00:00');
      // A 59,999 s le falta menos de medio cuadro para el minuto: cae en el mismo cuadro que 60 s.
      expect(secondsToFrames(59.999, rate)).toBe(secondsToFrames(60, rate));
    }
    expect(secondsToTimecode(59.999, rateOf(25))).toBe('00:01:00:00');
    expect(secondsToTimecode(3600, rateOf(25))).toBe('01:00:00:00');
    expect(secondsToTimecode(3600, rateOf(24))).toBe('01:00:00:00');
    // Non-drop en 29,97: una hora real son 107 892 cuadros, que se rotulan como 59 min 56 s 12 cuadros.
    expect(secondsToFrames(3600, rateOf(29.97))).toBe(107892);
    expect(secondsToTimecode(3600, rateOf(29.97))).toBe('00:59:56:12');
    expect(secondsToFrames(3600, rateOf(23.976))).toBe(86314);
    expect(secondsToFrames(3600, rateOf(59.94))).toBe(215784);
  });

  it('redondea al cuadro más cercano sin errores de coma flotante', () => {
    expect(secondsToFrames(0.4, rateOf(25))).toBe(10);
    expect(secondsToFrames(0.02, rateOf(25))).toBe(1); // medio cuadro: hacia arriba
    expect(secondsToFrames(0.019, rateOf(25))).toBe(0);
    expect(secondsToFrames(1, rateOf(29.97))).toBe(30);
    expect(secondsToFrames(10, rateOf(29.97))).toBe(300);
    expect(framesToSeconds(30, rateOf(29.97))).toBeCloseTo(1.001, 6);
  });

  it('ida y vuelta entre cuadros y timecode', () => {
    for (const fps of FRAME_RATES) {
      const rate = rateOf(fps);
      const samples = [0, 1, rate.timebase - 1, rate.timebase, 123_457, rate.timebase * 7200 + 7];
      for (const frames of samples) {
        expect(timecodeToFrames(framesToTimecode(frames, rate), rate)).toBe(frames);
      }
    }
    expect(framesToTimecode(30 * 3600 + 30 * 61 + 29, rateOf(29.97))).toBe('01:01:01:29');
  });

  it('rechaza timecodes imposibles para la base', () => {
    expect(timecodeToFrames('00:00:00:25', rateOf(25))).toBeNull();
    expect(timecodeToFrames('00:60:00:00', rateOf(25))).toBeNull();
    expect(timecodeToFrames('1:00:00', rateOf(25))).toBeNull();
    expect(timecodeToFrames('01:00:00;12', rateOf(29.97))).toBe(108012);
  });
});
