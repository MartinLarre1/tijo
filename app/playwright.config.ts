import { defineConfig } from '@playwright/test';

// Por defecto usa el Chrome instalado (no descarga nada fuera de la carpeta del proyecto).
// Sin Chrome:  PW_CHANNEL= npx playwright install chromium   y luego  PW_CHANNEL= npm run test:e2e
const channel = process.env.PW_CHANNEL ?? 'chrome';

export default defineConfig({
  testDir: 'tests/e2e',
  // Genera los videos sintéticos de prueba una sola vez (ver tests/e2e/global-setup.ts).
  globalSetup: './tests/e2e/global-setup.ts',
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    channel: channel || undefined,
    trace: 'retain-on-failure',
  },
  webServer: {
    // `npm run test:e2e` hace el build primero; aquí solo se sirve `dist/` con las cabeceras reales.
    command: 'npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
