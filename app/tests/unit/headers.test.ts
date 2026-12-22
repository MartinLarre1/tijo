import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_PROVIDERS } from '../../src/providers/models';
import {
  headersForPath,
  matchesPattern,
  parseHeadersFile,
} from '../../vite-plugins/hosting-headers';

const file = readFileSync(resolve(import.meta.dirname, '../../public/_headers'), 'utf8');
const rules = parseHeadersFile(file);

const SAMPLE_PATHS = [
  '/',
  '/planes',
  '/app/nuevo',
  '/assets/index-abc.js',
  '/fonts/a.woff2',
  '/assets/motor.1-2.abc.wasm',
  '/brand/x.svg',
];

describe('parseHeadersFile / matchesPattern', () => {
  it('lee rutas y cabeceras, ignorando comentarios y líneas vacías', () => {
    const parsed = parseHeadersFile(
      '# comentario\n\n/a/*\n  X-One: 1\n  X-Two: valor: con dos puntos\n/b\n  X-Three: 3\n',
    );
    expect(parsed).toEqual([
      { pattern: '/a/*', headers: { 'X-One': '1', 'X-Two': 'valor: con dos puntos' } },
      { pattern: '/b', headers: { 'X-Three': '3' } },
    ]);
  });

  it('falla con un mensaje claro si hay una cabecera sin ruta', () => {
    expect(() => parseHeadersFile('  X-Orphan: 1\n')).toThrow(/sin ruta/);
  });

  it('el comodín * cubre subrutas; una ruta sin comodín solo coincide exacta', () => {
    expect(matchesPattern('/*', '/cualquier/cosa')).toBe(true);
    expect(matchesPattern('/assets/*', '/assets/x.js')).toBe(true);
    expect(matchesPattern('/assets/*', '/otra/x.js')).toBe(false);
    expect(matchesPattern('/planes', '/planes')).toBe(true);
    expect(matchesPattern('/planes', '/planes/x')).toBe(false);
    expect(matchesPattern('/a.b', '/aXb')).toBe(false); // el punto es literal
  });
});

it('si dos reglas repiten una cabecera se unen con una coma, como en Cloudflare', () => {
  const repeated = parseHeadersFile(
    '/*\n  X-Robots-Tag: noindex\n/a/*\n  X-Robots-Tag: nosnippet\n',
  );
  expect(headersForPath(repeated, '/a/b')['X-Robots-Tag']).toBe('noindex, nosnippet');
});

describe('public/_headers (fuente única de cabeceras)', () => {
  it('respeta el formato de Cloudflare: 100 reglas, 2.000 caracteres por línea y un solo * por ruta', () => {
    expect(rules.length).toBeLessThanOrEqual(100);
    for (const line of file.split(/\r?\n/)) expect(line.length).toBeLessThanOrEqual(2000);
    for (const { pattern } of rules) expect(pattern.split('*').length).toBeLessThanOrEqual(2);
  });

  it('ninguna cabecera se define en dos reglas que coincidan con la misma ruta', () => {
    for (const path of SAMPLE_PATHS) {
      const seen = new Set<string>();
      for (const rule of rules.filter((r) => matchesPattern(r.pattern, path))) {
        for (const name of Object.keys(rule.headers)) {
          expect(seen.has(name.toLowerCase()), `${name} repetida en ${path}`).toBe(false);
          seen.add(name.toLowerCase());
        }
      }
    }
  });

  it('toda ruta lleva las cabeceras de seguridad básicas', () => {
    for (const path of SAMPLE_PATHS) {
      const headers = headersForPath(rules, path);
      expect(headers['X-Content-Type-Options']).toBe('nosniff');
      expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
      expect(headers['X-Frame-Options']).toBe('DENY');
      expect(headers['Permissions-Policy']).toContain('camera=()');
      expect(headers['Content-Security-Policy']).toBeTruthy();
    }
  });

  it('la CSP es estricta: solo mismo origen, sin scripts en línea ni eval, sin CDN externos', () => {
    const csp = headersForPath(rules, '/')['Content-Security-Policy'] ?? '';
    const directives = Object.fromEntries(
      csp.split(';').map((d) => {
        const [name, ...values] = d.trim().split(/\s+/);
        return [name, values];
      }),
    ) as Record<string, string[]>;

    expect(directives['default-src']).toEqual(["'self'"]);
    // 'wasm-unsafe-eval' deja compilar WebAssembly (ONNX Runtime); NO es 'unsafe-eval' (eval de JS).
    expect(directives['script-src']).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(directives['frame-ancestors']).toEqual(["'none'"]);
    expect(directives['object-src']).toEqual(["'none'"]);
    expect(directives['worker-src']).toContain('blob:');
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
    // Los únicos orígenes externos son los modelos de Whisper y las APIs de IA, y solo para conectarse.
    expect(directives['connect-src']).toEqual([
      "'self'",
      'blob:', // ffmpeg.wasm recibe su .wasm, ya unido, como dirección blob: de la propia página
      'https://huggingface.co',
      'https://*.huggingface.co',
      'https://*.hf.co',
      ...Object.values(AI_PROVIDERS).map((provider) => provider.origin),
    ]);
    for (const [name, values] of Object.entries(directives)) {
      if (name !== 'connect-src') expect(values.join(' '), name).not.toMatch(/https?:/);
    }
  });

  it('aísla la página entre orígenes (COOP + COEP) para poder usar SharedArrayBuffer', () => {
    for (const path of SAMPLE_PATHS) {
      const headers = headersForPath(rules, path);
      expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin');
      expect(headers['Cross-Origin-Embedder-Policy']).toBe('require-corp');
    }
  });

  it('los archivos con hash tienen caché inmutable de un año y el HTML no recibe caché larga', () => {
    expect(headersForPath(rules, '/assets/index-abc.js')['Cache-Control']).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(headersForPath(rules, '/assets/motor.1-2.abc.wasm')['Cache-Control']).toContain(
      'immutable',
    );
    expect(headersForPath(rules, '/')['Cache-Control']).toBeUndefined();
    expect(headersForPath(rules, '/planes')['Cache-Control']).toBeUndefined();
  });
});
