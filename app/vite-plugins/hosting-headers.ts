// Aplica en `vite preview` las mismas cabeceras que el alojamiento (Cloudflare) aplicará en producción.
//
// La fuente de verdad es `public/_headers` (Vite la copia a `dist/` y Cloudflare la lee de ahí). Sin este plugin,
// `vite preview` ignora la CSP y los errores de CSP solo aparecerían ya desplegado.
// En `vite dev` NO se aplica: el HMR de React usa scripts en línea que la CSP bloquearía.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

export type HeaderRule = { pattern: string; headers: Record<string, string> };

/** Lee el formato de `_headers` de Cloudflare: rutas sin sangría y cabeceras con sangría debajo. */
export function parseHeadersFile(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let current: HeaderRule | null = null;
  text.split(/\r?\n/).forEach((raw, index) => {
    if (raw.trim() === '' || raw.trimStart().startsWith('#')) return;
    if (/^\s/.test(raw)) {
      const colon = raw.indexOf(':');
      if (!current || colon === -1) {
        throw new Error(
          `_headers, línea ${index + 1}: cabecera sin ruta o sin ":" -> "${raw.trim()}"`,
        );
      }
      current.headers[raw.slice(0, colon).trim()] = raw.slice(colon + 1).trim();
    } else {
      current = { pattern: raw.trim(), headers: {} };
      rules.push(current);
    }
  });
  return rules;
}

const escapeRegex = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** ¿La ruta cumple el patrón? `*` es un comodín que cubre cualquier cosa, incluidas las barras. */
export function matchesPattern(pattern: string, path: string): boolean {
  return new RegExp(`^${pattern.split('*').map(escapeRegex).join('.*')}$`).test(path);
}

/** Cabeceras que corresponden a una ruta. Si dos reglas repiten una, Cloudflare une los valores con una coma. */
export function headersForPath(rules: HeaderRule[], path: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rule of rules) {
    if (!matchesPattern(rule.pattern, path)) continue;
    for (const [name, value] of Object.entries(rule.headers)) {
      result[name] = result[name] === undefined ? value : `${result[name]}, ${value}`;
    }
  }
  return result;
}

export function hostingHeaders(): Plugin {
  return {
    name: 'tijo:hosting-headers',
    configurePreviewServer(server) {
      const file = resolve(server.config.root, server.config.build.outDir, '_headers');
      if (!existsSync(file)) {
        server.config.logger.warn(
          '[tijo:hosting-headers] no hay dist/_headers; ejecuta `npm run build` antes.',
        );
        return;
      }
      const rules = parseHeadersFile(readFileSync(file, 'utf8'));
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '/').split('?')[0] ?? '/';
        for (const [name, value] of Object.entries(headersForPath(rules, path))) {
          res.setHeader(name, value);
        }
        next();
      });
    },
  };
}
