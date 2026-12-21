import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const root = resolve(import.meta.dirname, '../../..');
// Los videos sintéticos los genera tests/e2e/global-setup.ts (una vez, antes de todos los tests).
const SAMPLE_30S = resolve(root, 'samples/test-30s.mp4');
const SAMPLE_130MIN = resolve(root, 'samples/test-130min.mp4');

const SRT =
  '1\n00:00:01,000 --> 00:00:03,500\nHola a todos.\n\n2\n00:00:04,000 --> 00:00:06,000\nBienvenidos.\n';

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  const summary = results.violations.map((v) => ({
    id: v.id,
    help: v.help,
    nodes: v.nodes.length,
  }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

/** Crea un proyecto a partir de una transcripción pegada (rápido: no necesita video). */
async function createTranscriptProject(page: Page, name: string) {
  await page.goto('/app/nuevo');
  await page.getByRole('button', { name: 'Transcripción' }).click();
  await page.getByLabel('Transcripción', { exact: true }).fill(SRT);
  await page.getByLabel('Nombre del proyecto').fill(name);
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

const card = (page: Page, name: string): Locator =>
  page.getByRole('listitem').filter({ hasText: name });

test.describe('lista vacía y primer proyecto', () => {
  test('sin proyectos explica qué hacer y lleva a crear uno', async ({ page }) => {
    await page.goto('/app');
    await expect(page.getByRole('heading', { level: 1, name: 'Tus proyectos' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Aún no tienes proyectos' })).toBeVisible();
    await page.getByRole('link', { name: 'Crear mi primer proyecto' }).click();
    await expect(page).toHaveURL(/\/app\/nuevo$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Nuevo proyecto' })).toBeVisible();
  });

  test('un proyecto creado se ve en la lista y persiste al recargar', async ({ page }) => {
    await createTranscriptProject(page, 'Mi podcast');
    await expect(page).toHaveURL(/\/app\/p\/[0-9a-f-]{36}$/);
    await expect(page.getByText('Transcripción · transcript.srt')).toBeVisible();

    await page.goto('/app');
    const item = card(page, 'Mi podcast');
    await expect(item).toBeVisible();
    await expect(item).toContainText('Creado');
    await expect(item).toContainText('Sin ideas todavía');
    await expect(page.getByText('1 de 20 proyectos')).toBeVisible();

    await page.reload();
    await expect(card(page, 'Mi podcast')).toBeVisible();
  });

  test('abrir un proyecto que no existe lo dice sin romper', async ({ page }) => {
    await page.goto('/app/p/no-existe');
    await expect(
      page.getByRole('heading', { level: 1, name: 'No encontramos ese proyecto' }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Volver a proyectos' }).click();
    await expect(page).toHaveURL(/\/app$/);
  });
});

test.describe('video de prueba (30 s)', () => {
  test('lee duración, resolución y miniatura, y crea el proyecto', async ({ page }) => {
    test.skip(!existsSync(SAMPLE_30S), 'Falta samples/test-30s.mp4 (necesita ffmpeg en el PATH)');
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').setInputFiles(SAMPLE_30S);

    const summary = page.getByRole('region', { name: 'Archivo elegido' });
    await expect(summary.getByText('test-30s.mp4')).toBeVisible();
    await expect(summary.getByText('30 s')).toBeVisible();
    await expect(summary.getByText('640×360')).toBeVisible();
    await expect(summary.getByAltText('Miniatura del video')).toBeVisible();
    await expect(page.getByLabel('Nombre del proyecto')).toHaveValue('test-30s');

    await page.getByLabel('Nombre del proyecto').fill('Mi primer video');
    await page.getByRole('button', { name: 'Crear proyecto' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Mi primer video' })).toBeVisible();
    await expect(page.getByText('Video · test-30s.mp4')).toBeVisible();

    await page.goto('/app');
    const item = card(page, 'Mi primer video');
    await expect(item).toContainText('30 s');
    await expect(item).toContainText('test-30s.mp4');
  });

  test('un archivo que no es de video, audio ni transcripción se rechaza con un mensaje claro', async ({
    page,
  }) => {
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'documento.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4'),
    });
    await expect(page.getByRole('alert')).toContainText('Tu navegador no puede leer este archivo');
    await expect(page.getByRole('button', { name: 'Crear proyecto' })).toBeDisabled();
  });

  test('soltar una transcripción en la zona cambia a la pestaña de transcripción', async ({
    page,
  }) => {
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'charla.srt',
      mimeType: 'application/x-subrip',
      buffer: Buffer.from(SRT),
    });
    await expect(page.getByLabel('Transcripción', { exact: true })).toHaveValue(SRT);
    await expect(page.getByText('Formato detectado: SRT')).toBeVisible();
    await expect(page.getByLabel('Nombre del proyecto')).toHaveValue('charla');
  });
});

test.describe('límite de duración de la beta (130 min)', () => {
  test('avisa y no deja crear el proyecto', async ({ page }) => {
    test.skip(
      !existsSync(SAMPLE_130MIN),
      'Falta samples/test-130min.mp4 (necesita ffmpeg en el PATH)',
    );
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').setInputFiles(SAMPLE_130MIN);
    await expect(page.getByRole('alert')).toContainText(
      'Este video dura 130 min y la beta permite hasta 120 min',
    );
    await expect(page.getByRole('button', { name: 'Crear proyecto' })).toBeDisabled();
  });
});

test.describe('acciones sobre un proyecto', () => {
  test('renombrar, duplicar, exportar, importar y eliminar', async ({ page }, testInfo) => {
    await createTranscriptProject(page, 'Podcast uno');
    await page.goto('/app');

    // Renombrar (diálogo con foco en el campo; Escape cancela y devuelve el foco al botón).
    await card(page, 'Podcast uno')
      .getByRole('button', { name: /^Renombrar/ })
      .click();
    const rename = page.getByRole('dialog', { name: 'Renombrar proyecto' });
    await expect(rename.getByLabel('Nombre del proyecto')).toHaveValue('Podcast uno');
    await page.keyboard.press('Escape');
    await expect(rename).toBeHidden();
    await expect(
      card(page, 'Podcast uno').getByRole('button', { name: /^Renombrar/ }),
    ).toBeFocused();

    await card(page, 'Podcast uno')
      .getByRole('button', { name: /^Renombrar/ })
      .click();
    await rename.getByLabel('Nombre del proyecto').fill('  Podcast renombrado ');
    await rename.getByRole('button', { name: 'Guardar nombre' }).click();
    await expect(page.getByRole('status')).toContainText('Proyecto renombrado.');
    await expect(card(page, 'Podcast renombrado')).toBeVisible();

    // Duplicar.
    await card(page, 'Podcast renombrado')
      .getByRole('button', { name: /^Duplicar/ })
      .click();
    await expect(page.getByRole('status')).toContainText('Proyecto duplicado.');
    await expect(card(page, 'Podcast renombrado (copia)')).toBeVisible();
    await expect(page.getByText('2 de 20 proyectos')).toBeVisible();

    // Exportar: el archivo trae el proyecto y NO trae rutas ni identificadores del archivo enlazado.
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      card(page, 'Podcast renombrado')
        .getByRole('button', { name: /^Exportar: Podcast renombrado$/ })
        .click(),
    ]);
    expect(download.suggestedFilename()).toBe('podcast-renombrado.tijo.json');
    const exportedPath = testInfo.outputPath('export.tijo.json');
    await download.saveAs(exportedPath);
    const exported = JSON.parse(readFileSync(exportedPath, 'utf8')) as {
      format: string;
      project: { name: string; source: Record<string, unknown> };
      transcript: { raw: { text: string } };
    };
    expect(exported.format).toBe('tijo-project');
    expect(exported.project.name).toBe('Podcast renombrado');
    expect(exported.transcript.raw.text).toContain('Hola a todos.');
    expect(exported.project.source).not.toHaveProperty('handleKey');

    // Importar el archivo exportado crea un proyecto más, sin pisar el original.
    await page.locator('input[type="file"]').setInputFiles(exportedPath);
    await expect(page.getByRole('status')).toContainText(
      'Proyecto «Podcast renombrado» importado.',
    );
    await expect(page.getByText('3 de 20 proyectos')).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'Podcast renombrado' })).toHaveCount(
      3,
    );

    // Eliminar: pide confirmación, cancelar no borra nada, confirmar borra solo ese proyecto.
    const copy = card(page, 'Podcast renombrado (copia)');
    await copy.getByRole('button', { name: /^Eliminar/ }).click();
    const confirm = page.getByRole('dialog', { name: '¿Eliminar este proyecto?' });
    await expect(confirm).toContainText('No se puede deshacer');
    await confirm.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByText('3 de 20 proyectos')).toBeVisible();

    await copy.getByRole('button', { name: /^Eliminar/ }).click();
    await confirm.getByRole('button', { name: 'Eliminar proyecto' }).click();
    await expect(page.getByRole('status')).toContainText('Proyecto eliminado.');
    await expect(page.getByText('2 de 20 proyectos')).toBeVisible();
    await expect(page.getByText('Podcast renombrado (copia)')).toHaveCount(0);

    await page.reload();
    await expect(page.getByText('2 de 20 proyectos')).toBeVisible();
  });

  test('importar un archivo que no sirve explica por qué', async ({ page }) => {
    await page.goto('/app');
    const input = page.locator('input[type="file"]');
    const importar = (name: string, content: string) =>
      input.setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(content) });

    await importar('roto.json', '{ esto no es json');
    await expect(page.getByRole('alert')).toContainText('No se pudo leer el archivo como JSON');

    await importar('otro.json', JSON.stringify({ hola: 'mundo' }));
    await expect(page.getByRole('alert')).toContainText('no es un proyecto de Tijo');

    await importar('nuevo.json', JSON.stringify({ format: 'tijo-project', schemaVersion: 99 }));
    await expect(page.getByRole('alert')).toContainText('versión más nueva de Tijo (formato 99)');

    await importar(
      'dañado.json',
      JSON.stringify({ format: 'tijo-project', schemaVersion: 1, project: {} }),
    );
    await expect(page.getByRole('alert')).toContainText('dañado o incompleto');

    await expect(page.getByRole('heading', { name: 'Aún no tienes proyectos' })).toBeVisible();
  });

  test('al llegar al máximo de la beta (20) no deja crear más y lo explica', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await createTranscriptProject(page, 'Base');
    await page.goto('/app');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      card(page, 'Base')
        .getByRole('button', { name: /^Exportar/ })
        .click(),
    ]);
    const file = testInfo.outputPath('base.tijo.json');
    await download.saveAs(file);

    const input = page.locator('input[type="file"]');
    for (let n = 2; n <= 20; n += 1) {
      await input.setInputFiles(file);
      await expect(page.getByText(`${n} de 20 proyectos`)).toBeVisible();
    }
    await input.setInputFiles(file);
    await expect(page.getByRole('alert')).toContainText('máximo de 20 proyectos');
    await expect(page.getByText('20 de 20 proyectos')).toBeVisible();

    // También lo frena al duplicar y al crear uno nuevo desde el formulario.
    await card(page, 'Base')
      .first()
      .getByRole('button', { name: /^Duplicar/ })
      .click();
    await expect(page.getByRole('alert')).toContainText('máximo de 20 proyectos');
    await page.goto('/app/nuevo');
    await page.getByRole('button', { name: 'Transcripción' }).click();
    await page.getByLabel('Transcripción', { exact: true }).fill(SRT);
    await page.getByLabel('Nombre del proyecto').fill('Uno de más');
    await page.getByRole('button', { name: 'Crear proyecto' }).click();
    await expect(page.getByRole('alert')).toContainText('máximo de 20 proyectos');
  });
});

test.describe('ajustes', () => {
  test('guarda motor, claves y duración, los recuerda y no deja guardar rangos inválidos', async ({
    page,
  }) => {
    await page.goto('/app/ajustes');
    await expect(page.getByRole('heading', { level: 1, name: 'Ajustes' })).toBeVisible();

    await page.getByLabel('Groq (envía el audio a Groq)').check();
    await expect(page.getByText('el audio sale de tu navegador')).toBeVisible();
    const key = page.getByLabel('Clave de Groq');
    await expect(key).toHaveAttribute('type', 'password');
    await key.fill('gsk_clave_de_prueba');

    // Fuera de 10-90 s: el navegador bloquea el envío y no se guarda nada.
    const min = page.getByLabel('Mínimo (s)');
    const max = page.getByLabel('Máximo (s)');
    await min.fill('5');
    await max.fill('200');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    expect(await min.evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(false);
    expect(await max.evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(false);
    await expect(page.getByRole('status').filter({ hasText: 'Cambios guardados.' })).toHaveCount(0);

    await min.fill('15');
    await max.fill('45');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Cambios guardados.' })).toBeVisible();

    await page.reload();
    await expect(page.getByLabel('Groq (envía el audio a Groq)')).toBeChecked();
    await expect(page.getByLabel('Clave de Groq')).toHaveValue('gsk_clave_de_prueba');
    await expect(page.getByLabel('Mínimo (s)')).toHaveValue('15');
    await expect(page.getByLabel('Máximo (s)')).toHaveValue('45');

    // Los ajustes guardados son los valores por defecto del formulario de nuevo proyecto.
    await page.goto('/app/nuevo');
    await expect(page.getByLabel('Motor de transcripción')).toHaveValue('groq');
    await expect(page.getByLabel('Mínimo (s)')).toHaveValue('15');
    await expect(page.getByLabel('Máximo (s)')).toHaveValue('45');

    // Borrar claves no toca el resto.
    await page.goto('/app/ajustes');
    await page.getByRole('button', { name: 'Borrar claves' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Claves borradas.' })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Clave de Groq')).toHaveValue('');
    await expect(page.getByLabel('Groq (envía el audio a Groq)')).toBeChecked();
  });

  test('el tema y el idioma se cambian desde ajustes', async ({ page }) => {
    await page.goto('/app/ajustes');
    await page.getByLabel('Claro', { exact: true }).check();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByLabel('Idioma de la interfaz').selectOption('en');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  });

  test('"Borrar todos los datos" pide confirmación y vacía todo', async ({ page }) => {
    await createTranscriptProject(page, 'Para borrar');
    await page.goto('/app/ajustes');
    await page.getByLabel('Clave de Groq').fill('secreta');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();

    await page.getByRole('button', { name: 'Borrar todos los datos de Tijo' }).click();
    const confirm = page.getByRole('dialog', { name: '¿Borrar todos los datos?' });
    await confirm.getByRole('button', { name: 'Cancelar' }).click();
    await page.goto('/app');
    await expect(card(page, 'Para borrar')).toBeVisible();

    await page.goto('/app/ajustes');
    await page.getByRole('button', { name: 'Borrar todos los datos de Tijo' }).click();
    await confirm.getByRole('button', { name: 'Borrar todo' }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto('/app');
    await expect(page.getByRole('heading', { name: 'Aún no tienes proyectos' })).toBeVisible();
    await page.goto('/app/ajustes');
    await expect(page.getByLabel('Clave de Groq')).toHaveValue('');
  });
});

test.describe('varias pestañas de Tijo abiertas a la vez', () => {
  test('"Borrar todos los datos" no se queda colgado por la otra pestaña, y esa pestaña sigue funcionando', async ({
    context,
  }) => {
    const first = await context.newPage();
    await createTranscriptProject(first, 'Proyecto en la pestaña A');
    await first.goto('/app');
    await expect(card(first, 'Proyecto en la pestaña A')).toBeVisible(); // la pestaña A tiene la base abierta

    const second = await context.newPage();
    await second.goto('/app/ajustes');
    await second.getByRole('button', { name: 'Borrar todos los datos de Tijo' }).click();
    await second
      .getByRole('dialog', { name: '¿Borrar todos los datos?' })
      .getByRole('button', { name: 'Borrar todo' })
      .click();
    await expect(second).toHaveURL(/\/$/, { timeout: 10_000 });

    // La pestaña A no se rompe: ve la base vacía y puede crear proyectos nuevos.
    await first.goto('/app');
    await expect(first.getByRole('heading', { name: 'Aún no tienes proyectos' })).toBeVisible();
    await createTranscriptProject(first, 'Proyecto nuevo');
    await first.goto('/app');
    await expect(card(first, 'Proyecto nuevo')).toBeVisible();
  });
});

test.describe('accesibilidad de las pantallas de /app (con datos)', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`axe sin violaciones, tema ${theme}`, async ({ page }) => {
      await page.addInitScript((value) => localStorage.setItem('tijo.theme', value), theme);
      await createTranscriptProject(page, 'Proyecto accesible');
      await expectNoAxeViolations(page); // detalle del proyecto

      await page.goto('/app');
      await expect(card(page, 'Proyecto accesible')).toBeVisible();
      await expectNoAxeViolations(page); // lista con una tarjeta

      await card(page, 'Proyecto accesible')
        .getByRole('button', { name: /^Renombrar/ })
        .click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoAxeViolations(page); // diálogo de renombrar
      await page.keyboard.press('Escape');

      await card(page, 'Proyecto accesible')
        .getByRole('button', { name: /^Eliminar/ })
        .click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoAxeViolations(page); // diálogo de eliminar
      await page.keyboard.press('Escape');

      await page.goto('/app/nuevo');
      await expectNoAxeViolations(page); // formulario vacío
      await page.getByRole('button', { name: 'Transcripción' }).click();
      await page.getByLabel('Transcripción', { exact: true }).fill(SRT);
      await expectNoAxeViolations(page); // con transcripción

      await page.goto('/app/ajustes');
      await expect(page.getByRole('heading', { level: 1, name: 'Ajustes' })).toBeVisible();
      await expectNoAxeViolations(page);
    });
  }

  test('el formulario con un video elegido (miniatura y datos) también cumple', async ({
    page,
  }) => {
    test.skip(!existsSync(SAMPLE_30S), 'Falta samples/test-30s.mp4 (necesita ffmpeg en el PATH)');
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').setInputFiles(SAMPLE_30S);
    await expect(page.getByAltText('Miniatura del video')).toBeVisible();
    await expectNoAxeViolations(page);
  });
});
