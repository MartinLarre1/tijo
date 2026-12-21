import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// Genera capturas de pantalla completas para revisarlas a ojo (test-results/screens/).
// No compara contra imágenes de referencia: la revisión visual la hace una persona.

const OUT = resolve(import.meta.dirname, '../../test-results/screens');
const PAGES = [
  { name: 'landing', path: '/' },
  { name: 'planes', path: '/planes' },
  { name: 'ayuda', path: '/ayuda' },
  { name: 'diagnostico', path: '/ayuda/diagnostico' },
  { name: 'app', path: '/app' },
  { name: 'app-nuevo', path: '/app/nuevo' },
  { name: 'app-ajustes', path: '/app/ajustes' },
  { name: '404', path: '/no-existe' },
];
const VIEWPORTS = {
  escritorio: { width: 1440, height: 900 },
  movil: { width: 375, height: 812 },
} as const;

mkdirSync(OUT, { recursive: true });

// Estados que no aparecen en una visita normal con Chrome: aviso de navegador y pantalla de error.
const FIREFOX_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';

for (const [viewportName, viewport] of Object.entries(VIEWPORTS)) {
  test(`aviso de navegador limitado, ${viewportName}`, async ({ browser }) => {
    const context = await browser.newContext({ userAgent: FIREFOX_UA, viewport });
    const page = await context.newPage();
    await page.goto('/app');
    await expect(
      page.getByRole('region', { name: 'Tu navegador tiene funciones limitadas' }),
    ).toBeVisible();
    await page.screenshot({ path: `${OUT}/aviso-firefox-${viewportName}.png` });
    await context.close();
  });

  test(`aviso de navegador no compatible, ${viewportName}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await page.addInitScript(() => {
      Object.defineProperty(window, 'WebAssembly', { value: undefined, configurable: true });
    });
    await page.goto('/app');
    await expect(page.getByRole('alert')).toBeVisible();
    await page.screenshot({ path: `${OUT}/aviso-incompatible-${viewportName}.png` });
    await context.close();
  });

  test(`pantalla de error, ${viewportName}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await page.route('**/assets/Plans-*.js', (route) => route.abort());
    await page.goto('/');
    // En móvil los enlaces están dentro del menú plegado: hay que abrirlo primero.
    if (viewport.width < 860) await page.getByRole('button', { name: 'Abrir menú' }).click();
    await page.locator('header').getByRole('link', { name: 'Planes' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Algo salió mal' })).toBeVisible();
    await page.screenshot({ path: `${OUT}/error-${viewportName}.png` });
    await context.close();
  });
}

// Pantallas de /app con datos: lista con tarjetas, diálogo, video elegido y video demasiado largo.
const SRT = '1\n00:00:01,000 --> 00:00:03,500\nHola a todos.\n';
const SAMPLE_30S = resolve(import.meta.dirname, '../../../samples/test-30s.mp4');
const SAMPLE_130MIN = resolve(import.meta.dirname, '../../../samples/test-130min.mp4');

async function makeProject(page: Page, name: string) {
  await page.goto('/app/nuevo');
  await page.getByRole('button', { name: 'Transcripción' }).click();
  await page.getByLabel('Transcripción', { exact: true }).fill(SRT);
  await page.getByLabel('Nombre del proyecto').fill(name);
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

for (const [viewportName, viewport] of Object.entries(VIEWPORTS)) {
  test(`app con datos, ${viewportName}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await makeProject(page, 'Podcast episodio 42');
    await makeProject(
      page,
      'Clase de fotografía (sesión larga con un nombre muy largo para probar el ajuste)',
    );
    await page.goto('/app');
    await expect(page.getByText('2 de 20 proyectos')).toBeVisible();
    await page.screenshot({ path: `${OUT}/app-lista-${viewportName}.png`, fullPage: true });

    await page.getByRole('button', { name: /^Eliminar: Podcast/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.screenshot({ path: `${OUT}/app-dialogo-${viewportName}.png` });
    await context.close();
  });

  test(`nuevo proyecto con video, ${viewportName}`, async ({ browser }) => {
    test.skip(!existsSync(SAMPLE_30S), 'Falta samples/test-30s.mp4');
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').setInputFiles(SAMPLE_30S);
    await expect(page.getByAltText('Miniatura del video')).toBeVisible();
    await page.screenshot({ path: `${OUT}/app-nuevo-video-${viewportName}.png`, fullPage: true });
    await context.close();
  });

  test(`nuevo proyecto con video demasiado largo, ${viewportName}`, async ({ browser }) => {
    test.skip(!existsSync(SAMPLE_130MIN), 'Falta samples/test-130min.mp4');
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').setInputFiles(SAMPLE_130MIN);
    await expect(page.getByRole('alert')).toContainText('130 min');
    await page.screenshot({ path: `${OUT}/app-nuevo-largo-${viewportName}.png`, fullPage: true });
    await context.close();
  });
}

// El menú móvil abierto es un estado propio: se captura aparte (solo el área visible).
for (const theme of ['dark', 'light'] as const) {
  test(`menú móvil abierto, tema ${theme}`, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.movil);
    await page.addInitScript((value) => localStorage.setItem('tijo.theme', value), theme);
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir menú' }).click();
    await expect(page.getByRole('button', { name: 'Cerrar menú' })).toBeVisible();
    await page.screenshot({ path: `${OUT}/menu-movil-${theme}.png` });
  });
}

for (const [viewportName, viewport] of Object.entries(VIEWPORTS)) {
  for (const theme of ['dark', 'light'] as const) {
    test.describe(`capturas ${viewportName} ${theme}`, () => {
      test.use({ viewport });

      for (const { name, path } of PAGES) {
        test(`${name}`, async ({ page }) => {
          await page.addInitScript((value) => localStorage.setItem('tijo.theme', value), theme);
          await page.goto(path);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await page.waitForLoadState('networkidle');
          await page.evaluate(() => document.fonts.ready);
          const file = `${OUT}/${name}-${viewportName}-${theme}.png`;
          await page.screenshot({ path: file, fullPage: true });
          expect(file).toBeTruthy();
        });
      }
    });
  }
}
