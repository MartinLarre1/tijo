import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

/**
 * Se ejecuta UNA vez antes de todas las pruebas (no una por worker): genera los videos sintéticos de
 * prueba si faltan. Hacerlo aquí evita que varios workers compitan por escribir el mismo archivo.
 * Sin ffmpeg en el PATH no genera nada y las pruebas que necesitan los videos se omiten solas.
 */
export default function globalSetup() {
  const appDir = resolve(import.meta.dirname, '../..');
  for (const kind of ['corto', 'medio', 'mudo', 'largo']) {
    execFileSync(process.execPath, ['scripts/make-sample-video.mjs', kind], {
      cwd: appDir,
      timeout: 280_000,
      stdio: 'inherit',
    });
  }
}
