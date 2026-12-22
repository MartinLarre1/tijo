// Los mismos e2e, pero contra el servidor local de Cloudflare en vez de `vite preview`: npm run test:e2e:cloudflare
import { defineConfig } from '@playwright/test';
import base from './playwright.config';

const url = 'http://localhost:8787';

export default defineConfig({
  ...base,
  outputDir: 'test-results/cloudflare',
  use: { ...base.use, baseURL: url },
  webServer: { command: 'npm run preview:cloudflare', url, timeout: 60_000 },
});
