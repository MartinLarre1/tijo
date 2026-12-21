import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { netlifyHeaders } from './vite-plugins/netlify-headers.ts';
import { resolveSiteUrl, siteMeta } from './vite-plugins/site-meta.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig(({ mode }) => {
  // Vite NO vuelca los archivos .env* a process.env mientras evalúa este archivo, así que se leen
  // aquí a propósito. Prioridad: el entorno real (por ejemplo, el de Netlify) > .env.local / .env.
  const fileEnv = loadEnv(mode, root, 'VITE_');
  const siteUrl = resolveSiteUrl({
    VITE_SITE_URL: process.env.VITE_SITE_URL ?? fileEnv.VITE_SITE_URL,
    URL: process.env.URL, // Netlify la define durante el build
  });

  return {
    plugins: [react(), siteMeta(siteUrl), netlifyHeaders()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    // Los workers (Whisper, lectura de audio) son módulos ES: con el formato por defecto (iife) Vite no puede
    // partirlos en archivos, y ONNX Runtime carga su módulo con `import()`.
    worker: { format: 'es' },
    build: {
      target: 'es2022',
    },
    server: { port: 5173 },
    preview: { port: 4173, strictPort: true },
    test: {
      include: ['tests/unit/**/*.test.ts'],
      environment: 'node',
    },
  };
});
