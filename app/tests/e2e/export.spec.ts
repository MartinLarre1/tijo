import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { validateXmeml } from '../../scripts/validate-xml.ts';
import { useFakeWhisper } from './helpers/fake-whisper';

const fixtures = resolve(import.meta.dirname, '../fixtures');
const SAMPLE_30S = resolve(import.meta.dirname, '../../../samples/test-30s.mp4'); // 640×360, 25 fps
const SRT_3MIN = readFileSync(resolve(fixtures, 'realistic.srt'), 'utf8');

/** Los títulos de la cola, en orden (cada elemento tiene un botón "Bajar <título>"). */
const queueTitles = (page: Page) =>
  page
    .getByRole('button', { name: /^Bajar / })
    .evaluateAll((buttons) =>
      buttons.map((button) => (button.getAttribute('aria-label') ?? '').replace(/^Bajar /, '')),
    );

/** Crea un proyecto con la transcripción de 3 minutos (modo heurístico) y elige las dos primeras ideas. */
async function projectWithQueue(page: Page, name = 'Estudio en casa') {
  await page.goto('/app/nuevo');
  await page.getByRole('button', { name: 'Transcripción' }).click();
  await page.getByLabel('Transcripción', { exact: true }).fill(SRT_3MIN);
  await page.getByLabel('Nombre del proyecto').fill(name);
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const pick = page.getByRole('button', { name: /^Para exportar:/ });
  await expect(pick.first()).toBeVisible();
  await pick.nth(0).click();
  await pick.nth(1).click();
  await page.getByRole('link', { name: 'Exportar (2)' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Exportar' })).toBeVisible();
}

test.describe('exportación', () => {
  test('humo: landing, importar un SRT, ver ideas heurísticas y exportar un EDL', async ({
    page,
  }, testInfo) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Probar Tijo' }).first().click();
    await expect(page).toHaveURL(/\/app$/);
    await projectWithQueue(page);

    // Proyecto de solo transcripción: no hay tasa detectada, hay que elegirla antes de descargar.
    await expect(
      page.getByText(/No pudimos detectar los cuadros por segundo/).first(),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Descargar todo en un .zip' })).toHaveCount(0);
    await page.getByLabel('Cuadros por segundo').selectOption('25');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /^Descargar .*\.edl$/ }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('estudio-en-casa.edl');
    const edlPath = testInfo.outputPath('export.edl');
    await download.saveAs(edlPath);
    const edl = readFileSync(edlPath, 'utf8');
    expect(edl.startsWith('TITLE: Tijo - Estudio en casa\nFCM: NON-DROP FRAME\n\n')).toBe(true);
    const events = edl.match(/^\d{3} {2}AX {7}[VA] {5}C {8}(\d\d:\d\d:\d\d:\d\d ?){4}$/gm) ?? [];
    expect(events).toHaveLength(4);
    // Sin video, el medio se nombra con la transcripción sin su extensión (no ".srt", que confundiría al editor).
    expect(edl).toContain('* FROM CLIP NAME: transcript\n');
    // El registro empieza en 01:00:00:00 y el segundo clip arranca donde termina el primero.
    const rec = events.map((line) => line.trim().split(/\s+/).slice(-2));
    expect(rec[0]?.[0]).toBe('01:00:00:00');
    expect(rec[2]?.[0]).toBe(rec[0]?.[1]);
    await expect(page.getByRole('status').filter({ hasText: 'se descargó' })).toBeVisible();
  });

  test('el .zip trae todo, el XML pasa la validación y la cola se reordena y se guarda', async ({
    page,
  }, testInfo) => {
    await projectWithQueue(page, 'Orden');
    await page.getByLabel('Cuadros por segundo').selectOption('29.97');

    const before = await queueTitles(page);
    expect(before).toHaveLength(2);
    await page.getByRole('button', { name: `Bajar ${before[0]}` }).click();
    await expect.poll(() => queueTitles(page)).toEqual([before[1], before[0]]);
    await expect(
      page.getByRole('status').filter({ hasText: 'ahora va en el lugar 2' }),
    ).toBeVisible();

    await page.getByLabel('Márgenes extra (handles)').selectOption('1');
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Exportar' })).toBeVisible();
    await expect.poll(() => queueTitles(page)).toEqual([before[1], before[0]]);
    await expect(page.getByLabel('Cuadros por segundo')).toHaveValue('29.97');
    await expect(page.getByLabel('Márgenes extra (handles)')).toHaveValue('1');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Descargar todo en un .zip' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('orden_tijo.zip');
    const zipPath = testInfo.outputPath('export.zip');
    await download.saveAs(zipPath);
    const entries = unzipSync(new Uint8Array(readFileSync(zipPath)));
    const names = Object.keys(entries).sort();
    for (const expected of [
      'linea-de-tiempo/orden.xml',
      'linea-de-tiempo/orden.edl',
      'orden.tijo.json',
      'orden.csv',
      'LEEME.txt',
    ]) {
      expect(names).toContain(expected);
    }
    expect(names.filter((name) => name.endsWith('.srt')).length).toBeGreaterThanOrEqual(2);

    const xml = strFromU8(entries['linea-de-tiempo/orden.xml']!);
    expect(validateXmeml(xml)).toEqual([]);
    expect(xml).toContain('<ntsc>TRUE</ntsc>');
    const firstSrt = names.find((name) => /_01_.*\.srt$/.test(name));
    expect(strFromU8(entries[firstSrt!]!)).toMatch(/^1\n00:00:0\d,\d{3} --> /);
    const project = JSON.parse(strFromU8(entries['orden.tijo.json']!)) as {
      ideas: { title: string; exportOrder?: number }[];
    };
    expect(project.ideas.find((idea) => idea.exportOrder === 0)?.title).toBe(before[1]);

    await page.getByRole('button', { name: `Quitar ${before[0]} de la cola` }).click();
    await expect.poll(() => queueTitles(page)).toEqual([before[1]]);
  });

  test('proyecto con video procesado: usa la tasa detectada y el XML lleva el tamaño y el encuadre', async ({
    page,
    context,
  }, testInfo) => {
    test.skip(!existsSync(SAMPLE_30S), 'Falta samples/test-30s.mp4');
    test.setTimeout(120_000);
    await useFakeWhisper(context);
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').first().setInputFiles(SAMPLE_30S);
    await page.getByLabel('Mínimo (s)').fill('10');
    await page.getByLabel('Máximo (s)').fill('15');
    await page.getByRole('button', { name: 'Analizar' }).click();
    await expect(page).toHaveURL(/\/app\/p\/[^/]+$/, { timeout: 60_000 });
    // El Whisper falso dice una palabra por segundo y en 30 s no hay ideas: se cambia la transcripción por una
    // de verdad. El procesamiento ya midió los cuadros por segundo del video, que es lo que se prueba aquí.
    await page.getByRole('button', { name: 'Cambiar transcripción' }).click();
    const dialog = page.getByRole('dialog', { name: 'Añadir transcripción' });
    await dialog
      .getByLabel('Elegir archivo')
      .setInputFiles(resolve(fixtures, 'transcript-30s.srt'));
    await dialog.getByRole('button', { name: 'Importar y buscar ideas' }).click();
    const pick = page.getByRole('button', { name: /^Para exportar:/ });
    await expect(pick.first()).toBeVisible();
    await pick.first().click();
    await page.getByRole('link', { name: 'Exportar (1)' }).click();

    // test-30s.mp4 es de 25 fps: se detecta sola, sin aviso ni "Elige…".
    const fps = page.getByLabel('Cuadros por segundo');
    await expect(fps).toHaveValue('25');
    await expect(fps.locator('option:checked')).toHaveText('25 (detectado en el video)');
    await expect(fps.locator('option', { hasText: 'Elige' })).toHaveCount(0);
    await expect(page.getByText(/No pudimos detectar|no es una tasa estándar/)).toHaveCount(0);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /^Descargar .*\.xml$/ }).click(),
    ]);
    const path = testInfo.outputPath('video.xml');
    await download.saveAs(path);
    const xml = readFileSync(path, 'utf8');
    expect(validateXmeml(xml)).toEqual([]);
    expect(xml).toContain('<pathurl>file://localhost/test-30s.mp4</pathurl>');
    expect(xml).toMatch(/<width>640<\/width>\s*<height>360<\/height>/);
    expect(xml).toMatch(/<width>1080<\/width>\s*<height>1920<\/height>/);
    // Encuadre 9:16 de un video de 360 px de alto: 202,5 px de ancho; 1080 / 202,5 = 5,333 -> 533.333 %.
    expect(xml).toContain('<value>533.333</value>');
  });

  const viewports = {
    escritorio: { width: 1440, height: 900 },
    movil: { width: 375, height: 812 },
  };
  for (const theme of ['dark', 'light'] as const) {
    for (const [name, viewport] of Object.entries(viewports)) {
      test(`axe: pantalla de exportación, ${name}, tema ${theme}`, async ({ page }, testInfo) => {
        await page.setViewportSize(viewport);
        await page.addInitScript((value) => localStorage.setItem('tijo.theme', value), theme);
        await projectWithQueue(page, 'Accesible');
        await page.getByLabel('Cuadros por segundo').selectOption('25');
        await page.waitForLoadState('networkidle');
        await page.evaluate(() => document.fonts.ready);
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        const summary = results.violations.map((v) => ({
          id: v.id,
          help: v.help,
          nodes: v.nodes.slice(0, 3).map((n) => n.target),
        }));
        expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
        await page.screenshot({
          path: testInfo.outputPath(`export-${name}-${theme}.png`),
          fullPage: true,
        });
      });
    }
  }
});
