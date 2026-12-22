import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  MAX_SHORT_SECONDS,
  MIN_SHORT_SECONDS,
  clampLengths,
  normalizeSettings,
} from '../../src/core/settings';
import { availableEngines } from '../../src/core/types';

describe('clampLengths', () => {
  it('deja pasar rangos válidos', () => {
    expect(clampLengths(20, 60)).toEqual({ min: 20, max: 60 });
  });

  it('limita entre 10 y 90 s y garantiza mínimo <= máximo', () => {
    expect(clampLengths(1, 500)).toEqual({ min: MIN_SHORT_SECONDS, max: MAX_SHORT_SECONDS });
    expect(clampLengths(80, 30)).toEqual({ min: 80, max: 80 });
    expect(clampLengths(95, 99)).toEqual({ min: 90, max: 90 });
  });

  it('redondea y tolera valores no numéricos', () => {
    expect(clampLengths(20.6, 59.4)).toEqual({ min: 21, max: 59 });
    expect(clampLengths(Number.NaN, Number.NaN)).toEqual({ min: 20, max: 60 });
  });
});

describe('normalizeSettings', () => {
  it('con nada o con basura devuelve los ajustes por defecto', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings('texto')).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings([1, 2])).toEqual(DEFAULT_SETTINGS);
  });

  it('conserva los valores válidos', () => {
    const settings = normalizeSettings({
      transcriptionEngine: 'groq',
      ideasProvider: 'gemini',
      apiKeys: { gemini: '  AIza-abc  ', groq: 'gsk_123' },
      models: { groq: 'openai/gpt-oss-20b', otro: 'x', openai: 3 },
      defaultMinLen: 25,
      defaultMaxLen: 45,
      remoteAudioConfirmed: { groq: true },
    });
    expect(settings).toEqual({
      transcriptionEngine: 'groq',
      ideasProvider: 'gemini',
      apiKeys: { gemini: 'AIza-abc', groq: 'gsk_123' },
      models: { groq: 'openai/gpt-oss-20b' },
      defaultMinLen: 25,
      defaultMaxLen: 45,
      remoteAudioConfirmed: { groq: true },
    });
  });

  it('cada campo malo vuelve a su valor por defecto sin afectar al resto', () => {
    const settings = normalizeSettings({
      transcriptionEngine: 'motor-inventado',
      ideasProvider: 'groq',
      apiKeys: { openai: 123, anthropic: '   ', inventado: 'x', groq: 'ok' },
      defaultMinLen: 'veinte',
      defaultMaxLen: 1000,
      remoteAudioConfirmed: { groq: 'si', openai: true, otro: true },
    });
    expect(settings.transcriptionEngine).toBe(DEFAULT_SETTINGS.transcriptionEngine);
    expect(settings.ideasProvider).toBe('groq');
    expect(settings.apiKeys).toEqual({ groq: 'ok' });
    expect(settings.defaultMinLen).toBe(20);
    expect(settings.defaultMaxLen).toBe(90);
    expect(settings.remoteAudioConfirmed).toEqual({ openai: true });
  });

  it('un motor retirado por su proveedor deja de ofrecerse y vuelve al local', () => {
    const before = new Date('2027-02-25T12:00:00Z');
    const after = new Date('2027-02-26T12:00:00Z');
    expect(availableEngines(before)).toContain('openai');
    expect(availableEngines(after)).toEqual(['local-tiny', 'local-base', 'groq']);
    const raw = { transcriptionEngine: 'openai' };
    expect(normalizeSettings(raw, before).transcriptionEngine).toBe('openai');
    expect(normalizeSettings(raw, after).transcriptionEngine).toBe('local-base');
  });

  it('no comparte referencias con los valores por defecto (no se pueden alterar por accidente)', () => {
    const a = normalizeSettings(undefined);
    a.apiKeys.groq = 'x';
    expect(normalizeSettings(undefined).apiKeys).toEqual({});
    expect(DEFAULT_SETTINGS.apiKeys).toEqual({});
  });
});
