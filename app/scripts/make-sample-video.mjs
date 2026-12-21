// Genera videos de prueba SINTÉTICOS (patrón de colores + tono) con el ffmpeg instalado en tu equipo.
// Sirven para las pruebas e2e y no usan material con derechos de autor. Se guardan en `samples/`.
//
// Uso:  node scripts/make-sample-video.mjs [corto|largo]
//   corto -> samples/test-30s.mp4   (30 s, 640x360: es el que usan las pruebas normales)
//   largo -> samples/test-130min.mp4 (130 min de baja resolución: supera el límite de la beta)
//
// Sin ffmpeg en el PATH no hace nada (sale con código 0) y las pruebas que lo necesitan se omiten.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const samples = join(root, 'samples');

const PRESETS = {
  corto: { file: 'test-30s.mp4', seconds: 30, size: '640x360', rate: 25 },
  // A 1 fps y 160x90 son pocos fotogramas: se codifica en segundos y pesa poco.
  largo: { file: 'test-130min.mp4', seconds: 130 * 60, size: '160x90', rate: 1 },
};

const name = process.argv[2] ?? 'corto';
const preset = PRESETS[name];
if (!preset) {
  console.error(`Preset desconocido "${name}". Usa: ${Object.keys(PRESETS).join(', ')}`);
  process.exit(1);
}

const output = join(samples, preset.file);
if (existsSync(output)) {
  console.log(`Ya existe: ${output}`);
  process.exit(0);
}

const probe = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
if (probe.error || probe.status !== 0) {
  console.warn('ffmpeg no está disponible en el PATH: no se genera el video de prueba.');
  process.exit(0);
}

mkdirSync(samples, { recursive: true });
const run = spawnSync(
  'ffmpeg',
  [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    `testsrc=size=${preset.size}:rate=${preset.rate}`,
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=44100',
    '-t',
    String(preset.seconds),
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '35',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '32k',
    '-shortest',
    output,
  ],
  { stdio: 'inherit' },
);
if (run.status !== 0) {
  console.error('ffmpeg falló al generar el video de prueba.');
  process.exit(1);
}
console.log(`Generado: ${output}`);
