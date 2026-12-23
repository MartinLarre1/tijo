import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { TijoProjectFile } from '../../src/core/project-file';
import { useFakeWhisper } from './helpers/fake-whisper';

const root = resolve(import.meta.dirname, '../../..');
const fixtures = resolve(import.meta.dirname, '../fixtures');
const OUT = resolve(import.meta.dirname, '../../test-results/screens');
const SAMPLE_30S = resolve(root, 'samples/test-30s.mp4'); // 640×360
const SRT_3MIN = readFileSync(resolve(fixtures, 'realistic.srt'), 'utf8');
const SRT_30S_PATH = resolve(fixtures, 'transcript-30s.srt');

const TITLE = '¿Sabes cuál es el error más común al montar un estudio en casa?';

const cards = (page: Page): Locator => page.locator('ol[aria-label="Ideas del video"] > li');
const word = (page: Page, text: string): Locator =>
  page.getByRole('option', { name: text, exact: true }).first();
const inClip = (page: Page): Locator => page.getByRole('group', { name: 'En el clip' });
const edge = (page: Page, name: 'Inicio' | 'Final'): Locator =>
  page.getByRole('slider', { name: `${name} del clip` });
const edgeTime = async (page: Page, name: 'Inicio' | 'Final') =>
  Number(await edge(page, name).getAttribute('aria-valuenow'));
const save = (page: Page) => page.getByRole('button', { name: 'Guardar cambios' });
const videoTime = (page: Page) =>
  page.evaluate(() => document.querySelector('video')?.currentTime ?? -1);

/** Proyecto de solo transcripción, con el editor abierto en la idea del error más común. */
async function openTranscriptEditor(page: Page, name = 'Estudio') {
  await page.goto('/app/nuevo');
  await page.getByRole('button', { name: 'Transcripción' }).click();
  await page.getByLabel('Transcripción', { exact: true }).fill(SRT_3MIN);
  await page.getByLabel('Nombre del proyecto').fill(name);
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await page.getByRole('link', { name: `Editar: ${TITLE}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
}

/** Proyecto con video y transcripción importada, con el editor abierto en la primera idea. */
async function openVideoEditor(page: Page) {
  await page.goto('/app/nuevo');
  await page.locator('input[type="file"]').setInputFiles(SAMPLE_30S);
  await page.getByLabel('Nombre del proyecto').fill('Video corto');
  await page.getByLabel('Mínimo (s)').fill('10');
  await page.getByLabel('Máximo (s)').fill('15');
  await page.getByRole('button', { name: 'Crear sin transcribir' }).click();
  await page.getByRole('button', { name: 'Añadir transcripción' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Añadir transcripción' });
  await dialog.getByLabel('Elegir archivo').setInputFiles(SRT_30S_PATH);
  await dialog.getByRole('button', { name: 'Importar y buscar ideas' }).click();
  await cards(page)
    .first()
    .getByRole('link', { name: /^Editar/ })
    .click();
  // La pantalla de ideas también tiene un selector de video: hay que esperar a estar en el editor.
  await expect(page.getByRole('heading', { name: 'Recorte' })).toBeVisible();
  await page.locator('#video-pick').setInputFiles(SAMPLE_30S);
  await expect
    .poll(() => page.evaluate(() => document.querySelector('video')?.readyState ?? 0))
    .toBeGreaterThanOrEqual(2);
}

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
  ).toEqual([]);
}

test.describe('editor con solo transcripción', () => {
  test('recortar por texto, deshacer, guardar: persiste y sale en el proyecto exportado', async ({
    page,
  }, testInfo) => {
    await openTranscriptEditor(page);
    const originalStart = await edgeTime(page, 'Inicio');
    await expect(save(page)).toBeDisabled();

    await word(page, 'La').click();
    await page.getByRole('button', { name: 'Empezar aquí' }).click();
    await expect(inClip(page).getByRole('option').first()).toHaveText('La');
    const trimmedStart = await edgeTime(page, 'Inicio');
    expect(trimmedStart).toBeGreaterThan(originalStart + 3);
    await expect(page.getByText('Cambios sin guardar', { exact: true })).toBeVisible();

    // Deshacer del todo deja el clip como estaba guardado: ya no hay nada que guardar.
    await page.keyboard.press('Control+z');
    expect(await edgeTime(page, 'Inicio')).toBe(originalStart);
    await expect(save(page)).toBeDisabled();
    await page.keyboard.press('Control+Shift+z');
    expect(await edgeTime(page, 'Inicio')).toBe(trimmedStart);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+y');
    expect(await edgeTime(page, 'Inicio')).toBe(trimmedStart);

    await page.keyboard.press('Control+s');
    await expect(page.getByText('Cambios guardados.')).toBeVisible();
    await page.reload();
    expect(await edgeTime(page, 'Inicio')).toBe(trimmedStart);

    // La tarjeta muestra el recorte nuevo y avisa que el puntaje es del original.
    await page.getByRole('link', { name: 'Volver a las ideas' }).click();
    const card = cards(page).filter({ hasText: 'Moviste el recorte' });
    await expect(card).toHaveCount(1);
    await expect(card).toContainText('00:00:06 →');

    await page.goto('/app');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Exportar: Estudio' }).click(),
    ]);
    const path = testInfo.outputPath('estudio.tijo.json');
    await download.saveAs(path);
    const file = JSON.parse(readFileSync(path, 'utf8')) as TijoProjectFile;
    expect(file.ideas.filter((idea) => idea.edits).map((idea) => idea.edits?.start)).toEqual([
      trimmedStart,
    ]);
  });

  test('abrir el editor y salir no marca la idea como tocada', async ({ page }) => {
    await openTranscriptEditor(page);
    await page.getByRole('link', { name: 'Volver a las ideas' }).click();
    await expect(cards(page).first()).toBeVisible();
    const edited = await page.evaluate(
      () =>
        new Promise<number>((done) => {
          const open = indexedDB.open('tijo');
          open.onsuccess = () => {
            const all = open.result.transaction('ideas').objectStore('ideas').getAll();
            all.onsuccess = () =>
              done((all.result as { edits?: unknown }[]).filter((idea) => idea.edits).length);
          };
        }),
    );
    expect(edited).toBe(0);
  });

  test('los bordes se mueven con el teclado: palabra por palabra o en tiempo exacto', async ({
    page,
  }) => {
    await openTranscriptEditor(page);
    const first = inClip(page).getByRole('option').first();
    await expect(first).toHaveText('¿Sabes');
    await edge(page, 'Inicio').focus();
    await page.keyboard.press('ArrowRight');
    await expect(first).toHaveText('cuál');

    await page.getByLabel(/^Tiempo exacto/).check();
    const before = await edgeTime(page, 'Final');
    await edge(page, 'Final').focus();
    await page.keyboard.press('ArrowLeft');
    expect(await edgeTime(page, 'Final')).toBeCloseTo(before - 0.1, 3);

    const start = page.getByRole('textbox', { name: 'Inicio del clip' });
    await start.fill('0:03.250');
    await start.press('Enter');
    expect(await edgeTime(page, 'Inicio')).toBe(3.25);
    await start.fill('no es un tiempo');
    await start.press('Enter');
    await expect(start).toHaveValue('00:00:03.250');
    // Un clip al revés no se acepta y se explica.
    await start.fill('0:59');
    await start.press('Enter');
    await expect(page.getByRole('alert')).toContainText('menos de 1 segundo');
    expect(await edgeTime(page, 'Inicio')).toBe(3.25);
  });

  test('elegir palabras con el teclado y recortar a la selección; atajos I y O', async ({
    page,
  }) => {
    await openTranscriptEditor(page);
    await word(page, 'La').click();
    await word(page, 'La').focus();
    for (let i = 0; i < 9; i += 1) await page.keyboard.press('Shift+ArrowRight');
    await page.getByRole('button', { name: 'Recortar a la selección' }).click();
    await expect(inClip(page).getByRole('option')).toHaveCount(10);
    await expect(inClip(page).getByRole('option').first()).toHaveText('La');

    await word(page, 'mayoría').click();
    await page.keyboard.press('i');
    await expect(inClip(page).getByRole('option').first()).toHaveText('mayoría');
    await word(page, 'gasta').click();
    await page.keyboard.press('o');
    await expect(inClip(page).getByRole('option').last()).toHaveText('gasta');
  });

  test('corregir un subtítulo: se ve en la vista previa y sigue en su sitio al recortar', async ({
    page,
  }) => {
    await openTranscriptEditor(page);
    const frame = page.getByRole('group', { name: 'Vista previa del clip' });
    const list = page.getByRole('list', { name: 'Textos de los subtítulos' });
    const field = list.getByRole('textbox').first();
    await field.fill((await field.inputValue()).replace('Sabes', 'Conoces'));
    await field.press('Enter');
    await expect(frame).toContainText('¿Conoces');

    // Escribir en un campo no dispara atajos, y Ctrl+Z ahí es el del propio campo.
    await field.press('End');
    await field.pressSequentially(' io?');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await field.press('Escape');

    await word(page, 'cuál').click();
    await page.getByRole('button', { name: 'Empezar aquí' }).click();
    await expect(frame).not.toContainText('¿Conoces');
    await page.getByRole('button', { name: 'Deshacer' }).click();
    await word(page, '¿Sabes').click();
    await expect(frame).toContainText('¿Conoces');

    await list.getByRole('button', { name: /^Recuperar el texto original/ }).click();
    await expect(frame).toContainText('¿Sabes');
  });

  test('sin video, el clip se reproduce igual y se detiene al final', async ({ page }) => {
    await openTranscriptEditor(page);
    await word(page, 'La').click();
    await page.getByRole('button', { name: 'Empezar aquí' }).click();
    await word(page, 'gente').click();
    await page.getByRole('button', { name: 'Terminar aquí' }).click();
    await page.getByRole('button', { name: 'Reproducir clip' }).click();
    await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reproducir clip' })).toBeVisible();
    const seconds = page.getByText(/^\d+\.\d \/ \d+\.\d s$/);
    const [now, total] = ((await seconds.textContent()) ?? '').replace(' s', '').split(' / ');
    expect(now).toBe(total);
  });

  test('gancho opcional: apagado por defecto, y se ve al principio', async ({ page }) => {
    await openTranscriptEditor(page);
    const frame = page.getByRole('group', { name: 'Vista previa del clip' });
    const toggle = page.getByLabel(/^Mostrar un texto grande/);
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await page.getByLabel('Texto del gancho').fill('El error de todos');
    await expect(frame).toContainText('El error de todos');
    await word(page, 'mayoría').click();
    await expect(frame).not.toContainText('El error de todos');
  });

  test('salir con cambios sin guardar: avisa y deja elegir', async ({ page }) => {
    await openTranscriptEditor(page);
    const url = page.url();
    await word(page, 'La').click();
    await page.getByRole('button', { name: 'Empezar aquí' }).click();
    const back = page.getByRole('link', { name: 'Volver a las ideas' });
    const dialog = page.getByRole('dialog', { name: 'Tienes cambios sin guardar' });

    await back.click();
    await dialog.getByRole('button', { name: 'Seguir editando' }).click();
    await expect(dialog).toBeHidden();
    expect(page.url()).toBe(url);
    await expect(page.getByText('Cambios sin guardar', { exact: true })).toBeVisible();

    await back.click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(page.url()).toBe(url);

    await back.click();
    await dialog.getByRole('button', { name: 'Guardar y salir' }).click();
    await expect(cards(page).filter({ hasText: 'Moviste el recorte' })).toHaveCount(1);

    await page.goto(url);
    await page.getByRole('button', { name: 'Volver al original' }).click();
    await back.click();
    await dialog.getByRole('button', { name: 'Salir sin guardar' }).click();
    await expect(cards(page).filter({ hasText: 'Moviste el recorte' })).toHaveCount(1);
  });

  test('duplicar, dividir y agregar a exportación', async ({ page }) => {
    await openTranscriptEditor(page);
    const wordsBefore = await inClip(page).getByRole('option').count();

    await page.getByRole('button', { name: 'Agregar a exportación' }).click();
    await expect(page.getByText('En la cola de exportación', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Quitar de exportación' })).toBeVisible();

    await page.getByRole('button', { name: 'Duplicar' }).click();
    await page.getByRole('link', { name: /^Abrir «.*\(copia\)»$/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${TITLE} (copia)`);

    await word(page, 'La').click();
    await page.getByRole('button', { name: 'Dividir aquí' }).click();
    await expect(page.getByText('la segunda parte es una idea nueva')).toBeVisible();
    const firstPart = await inClip(page).getByRole('option').count();
    await page.getByRole('link', { name: /^Abrir «/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^La mayoría de la gente/);
    await expect(inClip(page).getByRole('option').first()).toHaveText('La');
    expect(firstPart + (await inClip(page).getByRole('option').count())).toBe(wordsBefore);
  });

  test('duplicar desde la tarjeta', async ({ page }) => {
    await openTranscriptEditor(page);
    await page.getByRole('link', { name: 'Volver a las ideas' }).click();
    await page.getByRole('button', { name: `Duplicar: ${TITLE}` }).click();
    await expect(page.getByRole('link', { name: `Editar: ${TITLE} (copia)` })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('link', { name: `Editar: ${TITLE} (copia)` })).toBeVisible();
  });

  test('una idea que no existe se explica', async ({ page }) => {
    await page.goto('/app/p/nada/idea/nada');
    await expect(page.getByRole('heading', { name: 'No encontramos esta idea' })).toBeVisible();
  });
});

test.describe('editor con video', () => {
  test.skip(!existsSync(SAMPLE_30S), 'Hace falta ffmpeg para generar samples/test-30s.mp4.');
  test.describe.configure({ timeout: 90_000 });

  test('muestra la onda del archivo, reproduce solo el clip y se detiene al final', async ({
    page,
  }) => {
    await openVideoEditor(page);
    await expect(page.locator('svg[data-audio="true"]')).toBeVisible();

    const end = await edgeTime(page, 'Final');
    const start = await edgeTime(page, 'Inicio');
    await expect.poll(() => videoTime(page)).toBeCloseTo(start, 1);
    // Se acorta el clip para no esperar: del final hacia atrás, en tiempo exacto.
    await page.getByLabel(/^Tiempo exacto/).check();
    const field = page.getByRole('textbox', { name: 'Final del clip' });
    await field.fill(String(Math.round(start + 2)));
    await field.press('Enter');
    const newEnd = await edgeTime(page, 'Final');
    expect(newEnd).toBeLessThan(end);
    await page.getByRole('button', { name: 'Reproducir clip' }).click();
    await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reproducir clip' })).toBeVisible();
    const stopped = await videoTime(page);
    expect(stopped).toBeGreaterThanOrEqual(newEnd - 0.05);
    expect(stopped).toBeLessThan(newEnd + 0.4);
  });

  test('arrastrar la imagen mueve el encuadre; un arrastre es un solo paso de deshacer', async ({
    page,
  }) => {
    await openVideoEditor(page);
    const slider = page.getByLabel('Posición horizontal');
    await expect(slider).toHaveValue('50');
    const box = await page.getByRole('group', { name: 'Vista previa del clip' }).boundingBox();
    if (!box) throw new Error('sin marco');
    const y = box.y + box.height / 3;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, y, { steps: 8 });
    await page.mouse.up();
    const moved = Number(await slider.inputValue());
    // La imagen va a la derecha: se ve más de la izquierda.
    expect(moved).toBeLessThan(45);

    await page.getByRole('button', { name: 'Deshacer' }).click();
    await expect(slider).toHaveValue('50');
    await expect(page.getByRole('button', { name: 'Deshacer' })).toBeDisabled();

    await slider.focus();
    await page.keyboard.press('End');
    await expect(slider).toHaveValue('100');
    // Lo que se ve es el borde derecho del video.
    const edges = await page.evaluate(() => {
      const video = document.querySelector('video')?.getBoundingClientRect();
      const frame = document.querySelector('video')?.parentElement?.getBoundingClientRect();
      return video && frame ? video.right - frame.right : NaN;
    });
    expect(Math.abs(edges)).toBeLessThan(2.5);
    await page.getByRole('button', { name: 'Centrar' }).click();
    await expect(slider).toHaveValue('50');

    await page.getByRole('button', { name: 'Ver todo el video' }).click();
    await expect(page.locator('canvas')).toBeVisible();
    await expect(slider).toHaveCount(0);
  });

  test('arrastrar un borde en la línea de tiempo se ajusta a una palabra', async ({ page }) => {
    await openVideoEditor(page);
    const handle = edge(page, 'Inicio');
    const before = await edgeTime(page, 'Inicio');
    const wordsBefore = await inClip(page).getByRole('option').count();
    const box = await handle.boundingBox();
    if (!box) throw new Error('sin borde');
    await page.mouse.move(box.x + 12, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + 40, { steps: 6 });
    await page.mouse.up();
    expect(await edgeTime(page, 'Inicio')).toBeGreaterThan(before);
    expect(await inClip(page).getByRole('option').count()).toBeLessThan(wordsBefore);
    // El video muestra el cuadro donde quedó el corte.
    await expect.poll(() => videoTime(page)).toBeCloseTo(await edgeTime(page, 'Inicio'), 1);
    await page.getByRole('button', { name: 'Deshacer' }).click();
    expect(await edgeTime(page, 'Inicio')).toBe(before);
  });

  test('el video elegido en el editor sigue ahí en las ideas y al volver, sin elegirlo de nuevo', async ({
    page,
  }) => {
    await openVideoEditor(page);
    await page.getByRole('link', { name: 'Volver a las ideas' }).click();
    await expect(cards(page).first()).toBeVisible();
    await expect(page.locator('video')).toBeVisible();
    await expect(page.locator('#video-pick')).toHaveCount(0);
    await cards(page)
      .nth(1)
      .getByRole('link', { name: /^Editar/ })
      .click();
    await expect(page.getByRole('heading', { name: 'Recorte' })).toBeVisible();
    await expect(page.locator('svg[data-audio="true"]')).toBeVisible();
  });

  test('con el audio ya extraído por Tijo, la onda se ve sin volver a elegir el video', async ({
    page,
    context,
  }) => {
    await useFakeWhisper(context);
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').first().setInputFiles(SAMPLE_30S);
    await page.getByLabel('Mínimo (s)').fill('10');
    await page.getByLabel('Máximo (s)').fill('20');
    await page.getByRole('button', { name: 'Analizar' }).click();
    await page
      .getByRole('link', { name: /^Editar/ })
      .first()
      .click({ timeout: 60_000 });
    await expect(page.locator('#video-pick')).toBeVisible();
    await expect(page.locator('svg[data-audio="true"]')).toBeVisible();
  });
});

for (const [name, viewport] of Object.entries({
  escritorio: { width: 1440, height: 900 },
  movil: { width: 375, height: 812 },
})) {
  for (const theme of ['dark', 'light'] as const) {
    test(`editor accesible y con captura: ${name}, tema ${theme}`, async ({ page }) => {
      test.skip(!existsSync(SAMPLE_30S), 'Falta samples/test-30s.mp4');
      test.setTimeout(90_000);
      await page.setViewportSize(viewport);
      await page.addInitScript((value) => localStorage.setItem('tijo.theme', value), theme);
      await openVideoEditor(page);
      await expect(page.locator('svg[data-audio="true"]')).toBeVisible();
      await inClip(page).getByRole('option').nth(3).click();
      await page.getByLabel(/^Mostrar un texto grande/).check();
      await page.getByLabel(/^Tiempo exacto/).check();
      await expectNoAxeViolations(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${OUT}/editor-${name}-${theme}.png`, fullPage: true });

      if (theme === 'dark') {
        const frame = page.getByRole('group', { name: 'Vista previa del clip' });
        await page.getByRole('button', { name: 'Karaoke' }).click();
        await frame.screenshot({ path: `${OUT}/editor-karaoke-${name}.png` });
        await page.getByRole('button', { name: 'Limpio' }).click();
        await page.getByRole('button', { name: 'Ver todo el video' }).click();
        await page.waitForTimeout(300);
        await frame.screenshot({ path: `${OUT}/editor-contener-${name}.png` });
        await page.getByRole('button', { name: '1:1' }).click();
        await frame.screenshot({ path: `${OUT}/editor-cuadrado-${name}.png` });
      }
    });
  }
}

for (const [name, viewport] of Object.entries({
  escritorio: { width: 1440, height: 900 },
  movil: { width: 375, height: 812 },
})) {
  test(`capturas del editor sin video y sus diálogos: ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openTranscriptEditor(page);
    await page.getByRole('button', { name: 'Atajos de teclado' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoAxeViolations(page);
    await page.screenshot({ path: `${OUT}/editor-atajos-${name}.png` });
    await page.keyboard.press('Escape');

    await word(page, 'La').click();
    await page.getByRole('button', { name: 'Empezar aquí' }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${OUT}/editor-sin-video-${name}.png` });
    await page.getByRole('link', { name: 'Volver a las ideas' }).click();
    const dialog = page.getByRole('dialog', { name: 'Tienes cambios sin guardar' });
    await expect(dialog).toBeVisible();
    await expectNoAxeViolations(page);
    await page.screenshot({ path: `${OUT}/editor-salir-${name}.png` });
    await dialog.getByRole('button', { name: 'Guardar y salir' }).click();
    const card = cards(page).filter({ hasText: 'Moviste el recorte' });
    await expect(card).toBeVisible();
    await card.screenshot({ path: `${OUT}/editor-tarjeta-${name}.png` });
    await expectNoAxeViolations(page);
  });
}
