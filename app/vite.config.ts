import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { hostingHeaders } from './vite-plugins/hosting-headers.ts';
import { hostingLimits } from './vite-plugins/hosting-limits.ts';
import { resolveSiteUrl, siteMeta } from './vite-plugins/site-meta.ts';
import { splitFiles } from './vite-plugins/split-files.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig(({ mode }) => {
  // Vite NO vuelca los archivos .env* a process.env mientras evalúa este archivo, así que se leen
  // aquí a propósito. Prioridad: el entorno real > .env.local / .env.
  const fileEnv = loadEnv(mode, root, 'VITE_');
  const siteUrl = resolveSiteUrl(process.env.VITE_SITE_URL ?? fileEnv.VITE_SITE_URL);

  return {
    plugins: [react(), splitFiles(), siteMeta(siteUrl), hostingHeaders(), hostingLimits()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
      // Variante de ONNX Runtime que no lleva incrustada una referencia a su .wasm de 27 MB: si la llevara, Vite
      // copiaría el archivo entero a `dist/`, además de los trozos (ver src/workers/whisper.worker.ts).
      conditions: [...defaultClientConditions, 'onnxruntime-web-use-extern-wasm'],
    },
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    // Los workers (Whisper, lectura de audio) son módulos ES: con el formato por defecto (iife) Vite no puede
    // partirlos en archivos, y ONNX Runtime carga su módulo con `import()`.
    worker: { format: 'es', plugins: () => [splitFiles()] },
    build: {
      target: 'es2022',
    },
    // @ffmpeg/ffmpeg abre su worker con `new URL('./worker.js', import.meta.url)`: si Vite lo empaqueta antes, en
    // desarrollo esa ruta deja de existir.
    optimizeDeps: { exclude: ['@ffmpeg/ffmpeg'] },
    server: { port: 5173 },
    preview: { port: 4173, strictPort: true },
    test: {
      include: ['tests/unit/**/*.test.ts'],
      environment: 'node',
    },
  };
});
