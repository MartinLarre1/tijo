import { describe, expect, it } from 'vitest';
import {
  MIN_FULL_CHROMIUM_VERSION,
  assessSupport,
  parseUserAgent,
} from '../../src/core/browser-support';

const UA = {
  chromeWin:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.51',
  opera:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  safariMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  chromeIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.6367.88 Mobile/15E148 Safari/604.1',
  firefoxIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/124.0 Mobile/15E148 Safari/605.1.15',
  chromeOld:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.0.0 Safari/537.36',
};

const ALL = { webAssembly: true, workers: true, indexedDB: true };

describe('parseUserAgent', () => {
  it.each([
    ['chromeWin', 'Chrome', 131, 'chromium'],
    ['edge', 'Edge', 131, 'chromium'],
    ['opera', 'Opera', 115, 'chromium'],
    ['firefox', 'Firefox', 133, 'gecko'],
    ['safariMac', 'Safari', 17, 'webkit'],
    ['chromeIos', 'Chrome', 124, 'webkit'],
    ['firefoxIos', 'Firefox', 124, 'webkit'],
  ] as const)('%s', (key, name, version, engine) => {
    expect(parseUserAgent(UA[key])).toEqual({ name, version, engine });
  });

  it('un user agent desconocido no rompe', () => {
    expect(parseUserAgent('curl/8.0')).toEqual({
      name: 'desconocido',
      version: null,
      engine: 'unknown',
    });
    expect(parseUserAgent('')).toEqual({ name: 'desconocido', version: null, engine: 'unknown' });
  });
});

describe('assessSupport', () => {
  it('Chrome y Edge recientes: soporte completo', () => {
    expect(assessSupport(parseUserAgent(UA.chromeWin), ALL)).toEqual({ tier: 'full', missing: [] });
    expect(assessSupport(parseUserAgent(UA.edge), ALL).tier).toBe('full');
  });

  it('Firefox y Safari: limitado (funciona, con restricciones)', () => {
    expect(assessSupport(parseUserAgent(UA.firefox), ALL).tier).toBe('limited');
    expect(assessSupport(parseUserAgent(UA.safariMac), ALL).tier).toBe('limited');
    expect(assessSupport(parseUserAgent(UA.chromeIos), ALL).tier).toBe('limited');
  });

  it('Chromium anterior al mínimo: limitado; justo en el mínimo: completo', () => {
    expect(assessSupport(parseUserAgent(UA.chromeOld), ALL).tier).toBe('limited');
    const atMin = {
      name: 'Chrome',
      version: MIN_FULL_CHROMIUM_VERSION,
      engine: 'chromium',
    } as const;
    expect(assessSupport(atMin, ALL).tier).toBe('full');
    expect(assessSupport({ ...atMin, version: MIN_FULL_CHROMIUM_VERSION - 1 }, ALL).tier).toBe(
      'limited',
    );
  });

  it('si falta algo esencial, no es compatible y dice qué falta', () => {
    const chrome = parseUserAgent(UA.chromeWin);
    expect(assessSupport(chrome, { ...ALL, indexedDB: false })).toEqual({
      tier: 'unsupported',
      missing: ['indexedDB'],
    });
    expect(
      assessSupport(chrome, { webAssembly: false, workers: false, indexedDB: true }).missing,
    ).toEqual(['webAssembly', 'workers']);
  });
});
