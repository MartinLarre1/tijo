import { describe, expect, it } from 'vitest';
import {
  PROCESSING_STAGES,
  STAGE_WEIGHTS,
  approximateTime,
  estimateRemainingSeconds,
  overallFraction,
  stageState,
} from '@/core/processing-stages';

describe('overallFraction', () => {
  it('los pesos suman 1', () => {
    const total = Object.values(STAGE_WEIGHTS).reduce((sum, weight) => sum + weight, 0);
    expect(total).toBeCloseTo(1, 10);
  });

  it('empieza en 0 y termina en 1', () => {
    expect(overallFraction('read', 0)).toBe(0);
    expect(overallFraction('done', 0)).toBe(1);
    expect(overallFraction('score', 1)).toBeCloseTo(1, 10);
  });

  it('crece con el avance dentro de una etapa y al cambiar de etapa', () => {
    expect(overallFraction('transcribe', 0)).toBeCloseTo(0.06, 10);
    expect(overallFraction('transcribe', 0.5)).toBeCloseTo(0.06 + 0.44, 10);
    expect(overallFraction('transcribe', 1)).toBeCloseTo(0.94, 10);
    expect(overallFraction('segment', 0)).toBeCloseTo(0.94, 10);
  });

  it('nunca retrocede al pasar a la siguiente etapa', () => {
    let previous = -1;
    for (const stage of PROCESSING_STAGES) {
      for (const fraction of [0, 0.25, 0.5, 1]) {
        const value = overallFraction(stage, fraction);
        expect(value).toBeGreaterThanOrEqual(previous);
        previous = value;
      }
    }
  });

  it('recorta avances fuera de 0 a 1', () => {
    expect(overallFraction('audio', -3)).toBe(overallFraction('audio', 0));
    expect(overallFraction('audio', 7)).toBe(overallFraction('audio', 1));
  });
});

describe('stageState', () => {
  it('marca hecha, actual y pendiente', () => {
    expect(stageState('read', 'transcribe')).toBe('done');
    expect(stageState('audio', 'transcribe')).toBe('done');
    expect(stageState('transcribe', 'transcribe')).toBe('current');
    expect(stageState('score', 'transcribe')).toBe('pending');
  });

  it('al terminar todo está hecho', () => {
    for (const stage of PROCESSING_STAGES) expect(stageState(stage, 'done')).toBe('done');
  });
});

describe('estimateRemainingSeconds', () => {
  it('con la velocidad real vista: 100 s de audio en 50 s reales y 400 s por hacer faltan 200 s', () => {
    expect(
      estimateRemainingSeconds({ audioDone: 100, audioTotal: 500, transcribingSeconds: 50 }),
    ).toBe(200);
  });

  it('no inventa una cifra antes de tener datos (menos de 20 s transcribiendo o nada hecho)', () => {
    expect(
      estimateRemainingSeconds({ audioDone: 30, audioTotal: 500, transcribingSeconds: 10 }),
    ).toBeNull();
    expect(
      estimateRemainingSeconds({ audioDone: 0, audioTotal: 500, transcribingSeconds: 60 }),
    ).toBeNull();
  });

  it('si ya terminó, no falta nada', () => {
    expect(
      estimateRemainingSeconds({ audioDone: 500, audioTotal: 500, transcribingSeconds: 80 }),
    ).toBe(0);
  });
});

describe('approximateTime', () => {
  it('menos de un minuto', () => {
    expect(approximateTime(0)).toEqual({ kind: 'lessThanAMinute' });
    expect(approximateTime(59)).toEqual({ kind: 'lessThanAMinute' });
  });

  it('redondea hacia arriba al minuto', () => {
    expect(approximateTime(60)).toEqual({ kind: 'minutes', minutes: 1 });
    expect(approximateTime(61)).toEqual({ kind: 'minutes', minutes: 2 });
    expect(approximateTime(719)).toEqual({ kind: 'minutes', minutes: 12 });
  });

  it('de una hora en adelante separa horas y minutos', () => {
    expect(approximateTime(3600)).toEqual({ kind: 'hours', hours: 1, minutes: 0 });
    expect(approximateTime(3600 + 61)).toEqual({ kind: 'hours', hours: 1, minutes: 2 });
    expect(approximateTime(2 * 3600 + 30 * 60)).toEqual({ kind: 'hours', hours: 2, minutes: 30 });
  });
});
