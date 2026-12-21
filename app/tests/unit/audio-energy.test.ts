import { describe, expect, it } from 'vitest';
import {
  ENERGY_STEP_SECONDS,
  SILENCE_DB,
  energyFrames,
  loudestWindow,
  loudestWindows,
  makeEnergyScorer,
  windowLoudness,
  type EnergyTrack,
} from '@/core/audio-energy';

function sine(frequency: number, rate: number, seconds: number, amplitude: number): Float32Array {
  const out = new Float32Array(Math.round(rate * seconds));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / rate);
  }
  return out;
}

/** Curva de energía con `quiet` dB salvo en los tramos indicados, que valen `loud` dB. */
function track(
  seconds: number,
  quiet: number,
  loud: number,
  loudRanges: [number, number][],
): EnergyTrack {
  const steps = Math.round(seconds / ENERGY_STEP_SECONDS);
  const db = new Float32Array(steps).fill(quiet);
  for (const [from, to] of loudRanges) {
    for (
      let i = Math.round(from / ENERGY_STEP_SECONDS);
      i < Math.round(to / ENERGY_STEP_SECONDS);
      i += 1
    ) {
      db[i] = loud;
    }
  }
  return { stepSeconds: ENERGY_STEP_SECONDS, db };
}

describe('energyFrames', () => {
  it('un tono de amplitud 0,5 mide -9 dBFS (RMS = 0,5 / raíz de 2)', () => {
    const frames = energyFrames(sine(440, 16000, 2, 0.5), 16000);
    expect(frames).toHaveLength(20);
    expect(frames[5]).toBeCloseTo(20 * Math.log10(0.5 / Math.SQRT2), 1);
  });

  it('el silencio digital vale -100 dB (no -Infinity)', () => {
    const frames = energyFrames(new Float32Array(1600), 16000);
    expect(Array.from(frames)).toEqual([SILENCE_DB]);
  });

  it('un tono dos veces más fuerte suma unos 6 dB', () => {
    const quiet = energyFrames(sine(300, 16000, 1, 0.1), 16000)[3] ?? 0;
    const loud = energyFrames(sine(300, 16000, 1, 0.2), 16000)[3] ?? 0;
    expect(loud - quiet).toBeCloseTo(6.02, 1);
  });

  it('un último tramo incompleto también cuenta', () => {
    expect(energyFrames(new Float32Array(1700), 16000)).toHaveLength(2);
  });
});

describe('windowLoudness', () => {
  it('ignora las pausas: usa el percentil 75, no el promedio', () => {
    // 10 s: 6 s hablando a -20 dB y 4 s de pausa a -60 dB.
    const t = track(10, -60, -20, [[0, 6]]);
    expect(windowLoudness(t, 0, 10)).toBeCloseTo(-20, 5);
  });

  it('un rango fuera de la curva da null', () => {
    const t = track(10, -40, -20, []);
    expect(windowLoudness(t, 50, 60)).toBeNull();
    expect(windowLoudness(t, 5, 5)).toBeNull();
  });
});

describe('makeEnergyScorer', () => {
  // 120 s a -40 dB con un tramo fuerte de 30 a 60 s a -15 dB.
  const t = track(120, -40, -15, [[30, 60]]);
  const scorer = makeEnergyScorer(t);

  it('un clip en lo más fuerte del video puntúa alto y uno en lo más bajo, bajo', () => {
    expect(scorer).not.toBeNull();
    const loud = scorer?.(35, 55) ?? 0;
    const quiet = scorer?.(80, 100) ?? 1;
    // Es un percentil (con rango medio en los empates). `score.ts` pasa de 0 a 1 entre 0,3 y 0,8; aquí el
    // 60% de los tramos son silenciosos, así que un clip silencioso queda cerca del 0,3 (puntaje 0) y uno
    // fuerte cerca del 0,8 (puntaje casi completo).
    expect(loud).toBeGreaterThan(0.75);
    expect(quiet).toBeLessThan(0.35);
    expect(loud).toBeGreaterThan(quiet + 0.4);
  });

  it('el resultado siempre está entre 0 y 1', () => {
    for (const [from, to] of [
      [0, 20],
      [25, 45],
      [58, 78],
      [100, 120],
    ] as const) {
      const value = scorer?.(from, to);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('es relativo al propio video: el mismo patrón a otro volumen da lo mismo', () => {
    const louder = makeEnergyScorer(track(120, -25, 0, [[30, 60]]));
    expect(louder?.(35, 55)).toBeCloseTo(scorer?.(35, 55) ?? -1, 5);
    expect(louder?.(80, 100)).toBeCloseTo(scorer?.(80, 100) ?? -1, 5);
  });

  it('sin audio suficiente (menos de 20 s) no hay energía', () => {
    expect(makeEnergyScorer(track(10, -40, -20, [[2, 4]]))).toBeNull();
  });

  it('si todo suena igual de fuerte no distingue nada y no suma ni resta', () => {
    expect(makeEnergyScorer(track(120, -30, -29, [[30, 60]]))).toBeNull();
    expect(makeEnergyScorer(track(120, -30, -30, []))).toBeNull();
  });

  it('un clip fuera de la curva da null', () => {
    expect(scorer?.(500, 520)).toBeNull();
  });
});

describe('loudestWindow', () => {
  /** 100 s a 100 Hz: silencio salvo un tramo con voz de 40 a 60 s. */
  const rate = 100;
  const audio = new Float32Array(100 * rate);
  for (let i = 40 * rate; i < 60 * rate; i += 1) audio[i] = 0.3;

  it('elige el tramo con más voz y no el silencio del principio', () => {
    const window = loudestWindow(audio, rate, 30, 5);
    expect(window?.length).toBe(30 * rate);
    // La ventana tiene que contener los 20 s con voz completos.
    expect(window?.filter((sample) => sample > 0).length).toBe(20 * rate);
  });

  it('un audio más corto que la ventana se devuelve entero (si tiene voz)', () => {
    const short = new Float32Array(10 * rate).fill(0.2);
    expect(loudestWindow(short, rate, 30)).toBe(short);
  });

  it('todo silencio no tiene nada que analizar', () => {
    expect(loudestWindow(new Float32Array(100 * rate), rate, 30)).toBeNull();
    expect(loudestWindow(new Float32Array(10 * rate), rate, 30)).toBeNull();
  });

  it('un audio vacío no tiene nada que analizar', () => {
    expect(loudestWindow(new Float32Array(0), rate, 30)).toBeNull();
  });
});

describe('loudestWindows', () => {
  const rate = 100;
  /** 200 s: voz fuerte de 10 a 40 s y voz más suave de 120 a 150 s; el resto, silencio. */
  const audio = new Float32Array(200 * rate);
  for (let i = 10 * rate; i < 40 * rate; i += 1) audio[i] = 0.5;
  for (let i = 120 * rate; i < 150 * rate; i += 1) audio[i] = 0.2;

  it('devuelve los tramos de más a menos fuerte y sin pisarse', () => {
    const windows = loudestWindows(audio, rate, 2, 30, 5);
    expect(windows).toHaveLength(2);
    expect(windows.every((window) => window.length === 30 * rate)).toBe(true);
    const level = (window: Float32Array) => Math.max(...window);
    expect(level(windows[0] ?? new Float32Array())).toBe(0.5);
    expect(level(windows[1] ?? new Float32Array())).toBeCloseTo(0.2, 5);
  });

  it('no devuelve dos tramos que se pisen aunque el segundo mejor sea vecino del primero', () => {
    const windows = loudestWindows(audio, rate, 5, 30, 5);
    // Solo hay dos zonas con voz separadas: el resto son silencio y no cuenta.
    expect(windows).toHaveLength(2);
  });

  it('pide menos de los que hay y devuelve solo los pedidos', () => {
    expect(loudestWindows(audio, rate, 1, 30, 5)).toHaveLength(1);
    expect(loudestWindows(audio, rate, 0, 30, 5)).toEqual([]);
  });

  it('un audio corto con voz sale entero y uno en silencio no sale', () => {
    const short = new Float32Array(10 * rate).fill(0.3);
    expect(loudestWindows(short, rate, 3, 30)).toEqual([short]);
    expect(loudestWindows(new Float32Array(10 * rate), rate, 3, 30)).toEqual([]);
  });
});
