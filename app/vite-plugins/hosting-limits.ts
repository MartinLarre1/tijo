// Hace fallar el build si `dist/` no cabe en el plan gratis de Cloudflare. Sin esto, el error aparecería al publicar.
// Límites de Workers Static Assets, verificados el 2026-12-22:
// https://developers.cloudflare.com/workers/platform/limits/#static-assets

import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

export const HOSTING_LIMITS = { fileBytes: 25 * 1024 * 1024, files: 20_000 };

/** Qué incumple la carpeta (lista vacía: todo cabe). */
export function hostingProblems(dir: string, limits = HOSTING_LIMITS): string[] {
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((name) => ({ name, stat: statSync(join(dir, name)) }))
    .filter(({ stat }) => stat.isFile());
  const problems = files
    .filter(({ stat }) => stat.size > limits.fileBytes)
    .map(
      ({ name, stat }) =>
        `${name} pesa ${stat.size} bytes y el máximo es ${limits.fileBytes}: impórtalo con "?chunks"`,
    );
  if (files.length > limits.files)
    problems.push(`hay ${files.length} archivos y el máximo es ${limits.files}`);
  return problems;
}

export function hostingLimits(): Plugin {
  let outDir = '';
  return {
    name: 'tijo:hosting-limits',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle(error) {
      if (error) return; // el build ya falló por otra cosa
      const problems = hostingProblems(outDir);
      if (problems.length > 0)
        throw new Error(`[tijo:hosting-limits] no se podría publicar:\n- ${problems.join('\n- ')}`);
    },
  };
}
