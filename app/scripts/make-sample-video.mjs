// Genera videos de prueba SINTÉTICOS (patrón de colores + tono) con el ffmpeg instalado en tu equipo.
// Sirven para las pruebas e2e y no usan material con derechos de autor. Se guardan en `samples/`.
//
// Uso:  node scripts/make-sample-video.mjs [corto|medio|largo|mudo]
//   corto -> samples/test-30s.mp4   (30 s, 640x360: es el que usan las pruebas normales)
//   medio -> samples/test-11min.mp4 (11 min de baja resolución: 3 bloques de audio, para pausar y reanudar)
//   largo -> samples/test-130min.mp4 (130 min de baja resolución: supera el límite de la beta)
//   mudo  -> samples/test-mute-5s.mp4 (5 s, SIN pista de audio: para probar el error "no tiene audio")
//
// Sin ffmpeg en el PATH no hace nada (sale con código 0) y las pruebas que lo necesitan se omiten.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const samples = join(root, 'samples');

const PRESETS = {
  corto: { file: 'test-30s.mp4', seconds: 30, size: '640x360', rate: 25 },
  // 11 min = 3 bloques de audio (300 + 300 + 60 s): sirve para probar pausar y reanudar entre bloques.
  medio: { file: 'test-11min.mp4', seconds: 11 * 60, size: '160x90', rate: 1 },
  mudo: { file: 'test-mute-5s.mp4', seconds: 5, size: '320x180', rate: 10, audio: false },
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
// Se escribe a un nombre temporal y se renombra al terminar: quien llegue mientras se genera nunca
// encontrará el archivo definitivo a medias (por ejemplo, dos procesos en paralelo).
const temporary = join(samples, `${preset.file}.${process.pid}.tmp.mp4`);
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
    ...(preset.audio === false
      ? []
      : ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100']),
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
    ...(preset.audio === false ? ['-an'] : ['-c:a', 'aac', '-b:a', '32k', '-shortest']),
    temporary,
  ],
  { stdio: 'inherit' },
);
if (run.status !== 0) {
  rmSync(temporary, { force: true });
  console.error('ffmpeg falló al generar el video de prueba.');
  process.exit(1);
}
if (existsSync(output)) {
  // Otro proceso terminó primero: se queda con el suyo.
  rmSync(temporary, { force: true });
} else {
  renameSync(temporary, output);
}
console.log(`Generado: ${output}`);
