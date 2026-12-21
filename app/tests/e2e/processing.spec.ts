import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { useFakeWhisper } from './helpers/fake-whisper';

const root = resolve(import.meta.dirname, '../../..');
// Los videos sintéticos los genera tests/e2e/global-setup.ts (una vez, antes de todos los tests).
const SAMPLE_30S = resolve(root, 'samples/test-30s.mp4');
const SAMPLE_11MIN = resolve(root, 'samples/test-11min.mp4'); // 3 bloques de audio: 300 + 300 + 60 s
const SAMPLE_MUTE = resolve(root, 'samples/test-mute-5s.mp4'); // video SIN pista de audio

test.skip(
  !existsSync(SAMPLE_30S) || !existsSync(SAMPLE_11MIN) || !existsSync(SAMPLE_MUTE),
  'Hace falta ffmpeg para generar los videos de prueba (ver scripts/make-sample-video.mjs).',
);

// Estas pruebas procesan videos de verdad (hasta 11 min) y se ejecutan en paralelo: se les da más tiempo.
test.describe.configure({ timeout: 120_000 });

/** Elige el archivo en "Nuevo proyecto" y pulsa "Analizar": llega a la pantalla de procesamiento. */
async function analyze(page: Page, sample: string, engine?: string) {
  await page.goto('/app/nuevo');
  await page.locator('input[type="file"]').first().setInputFiles(sample);
  await expect(page.getByLabel('Nombre del proyecto')).toHaveValue(/test-/);
  if (engine) await page.getByLabel('Motor de transcripción').selectOption({ label: engine });
  await page.getByRole('button', { name: 'Analizar' }).click();
  await expect(page).toHaveURL(/\/app\/p\/[^/]+\/procesando$/);
}

const ideaCards = (page: Page) => page.locator('ol[aria-label="Ideas del video"] > li');

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
  ).toEqual([]);
}

test.describe('procesar un video: de punta a punta', () => {
  test('lee el audio, transcribe, y termina en la pantalla de ideas con ideas', async ({
    page,
    context,
  }) => {
    await useFakeWhisper(context);
    await analyze(page, SAMPLE_11MIN);

    // Termina solo y lleva a la pantalla de ideas del proyecto (sin "/procesando").
    await expect(page).toHaveURL(/\/app\/p\/[^/]+$/, { timeout: 60_000 });
    await expect(page.getByRole('heading', { level: 1, name: 'test-11min' })).toBeVisible();
    await expect(ideaCards(page).first()).toBeVisible();
    await expect(page.getByText(/ideas encontradas en 11 min/)).toBeVisible();
  });

  test('se ven las seis etapas, el avance total y el tamaño del modelo antes de descargarlo', async ({
    page,
    context,
  }) => {
    await useFakeWhisper(context, { windowDelayMs: 300, downloadStepMs: 400 });
    await analyze(page, SAMPLE_11MIN);

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Transcribir y buscar ideas');
    const stages = page
      .getByRole('list')
      .filter({ hasText: 'Extraer el audio' })
      .getByRole('listitem');
    await expect(stages).toHaveCount(6);
    await expect(stages.nth(0)).toContainText('Leer el archivo');
    await expect(stages.nth(2)).toContainText('Transcribir con Whisper');
    await expect(stages.nth(5)).toContainText('Listo');

    const overall = page.getByRole('progressbar', { name: 'Progreso total' });
    await expect(overall).toBeVisible();
    // La descarga empieza cuando termina de extraerse el audio (con carga puede tardar unos segundos).
    await expect(page.getByText(/Descargando el modelo: .* de .*/)).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText(/Transcribiendo con la CPU \(4 hilos\)/)).toBeVisible();
    await expect(page.getByText('Idioma del audio: español')).toBeVisible();
    await expect(page.getByText(/Tiempo transcurrido/)).toBeVisible();
    // Al principio no hay datos para estimar: no inventa una cifra.
    await expect(page.getByText('Calculando el tiempo que falta…')).toBeVisible();
    await expect(stages.nth(1)).toHaveAttribute('class', /stageDone/);
    await expect(stages.nth(2)).toHaveAttribute('aria-current', 'step');
  });
});

test.describe('crear sin transcribir', () => {
  test('«Crear sin transcribir» no arranca nada, y desde el proyecto se puede transcribir después', async ({
    page,
    context,
  }) => {
    await useFakeWhisper(context);
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').first().setInputFiles(SAMPLE_30S);
    await expect(page.getByLabel('Nombre del proyecto')).toHaveValue(/test-/);
    await page.getByRole('button', { name: 'Crear sin transcribir' }).click();

    // Va a la pantalla del proyecto (no a la de procesamiento) y ofrece las dos vías.
    await expect(page).toHaveURL(/\/app\/p\/[^/]+$/);
    await expect(page.getByRole('link', { name: 'Transcribir con Whisper' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Añadir transcripción' }).first()).toBeVisible();

    // Desde ahí se puede transcribir: no hay archivo en memoria, así que lo pide y no arranca solo.
    await page.getByRole('link', { name: 'Transcribir con Whisper' }).click();
    await expect(page).toHaveURL(/\/procesando$/);
    await expect(page.getByRole('button', { name: 'Empezar' })).toBeDisabled();
    await page.getByLabel('Elegir el video').setInputFiles(SAMPLE_30S);
    await page.getByRole('button', { name: 'Empezar' }).click();
    await expect(page).toHaveURL(/\/app\/p\/[^/]+$/, { timeout: 60_000 });
  });

  test('un video que no es el del proyecto (otro tamaño) se rechaza y se puede elegir el correcto', async ({
    page,
    context,
  }) => {
    await useFakeWhisper(context);
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').first().setInputFiles(SAMPLE_30S);
    await page.getByRole('button', { name: 'Crear sin transcribir' }).click();
    await page.getByRole('link', { name: 'Transcribir con Whisper' }).click();
    // Hay que esperar a la pantalla nueva: la anterior también tiene un campo "Elegir el video".
    await expect(page).toHaveURL(/\/procesando$/);

    // Se elige otro video (el de 11 min): no es con el que se creó el proyecto.
    await page.getByLabel('Elegir el video').setInputFiles(SAMPLE_11MIN);
    await page.getByRole('button', { name: 'Empezar' }).click();
    await expect(
      page.getByText(/Este no es el archivo con el que se creó el proyecto/),
    ).toBeVisible();

    // Con el original, continúa y termina.
    await page.getByLabel('Elige otro archivo').setInputFiles(SAMPLE_30S);
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page).toHaveURL(/\/app\/p\/[^/]+$/, { timeout: 60_000 });
  });
});

test.describe('pausar, reanudar y cancelar', () => {
  test('pausar guarda lo hecho y reanudar continúa sin repetir el audio ni lo ya transcrito', async ({
    page,
    context,
  }) => {
    await useFakeWhisper(context, { windowDelayMs: 350 });
    await analyze(page, SAMPLE_11MIN);

    // El primer bloque (5 min) se guarda cuando el avance ya está en el segundo (después de 00:05:00).
    await expect(page.getByText(/Audio transcrito: 00:0[6-9]:/)).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Pausar y continuar después' }).click();

    await expect(page.getByText('En pausa.')).toBeVisible();
    await expect(page.getByText(/Lo que ya se hizo quedó guardado/)).toBeVisible();
    await expect(
      page.getByText(/3 de 3 bloques de audio extraídos y 1 bloques transcritos/),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Reanudar' }).click();
    await expect(page).toHaveURL(/\/app\/p\/[^/]+$/, { timeout: 90_000 });
    await expect(ideaCards(page).first()).toBeVisible();
    await expect(page.getByText(/ideas encontradas en 11 min/)).toBeVisible();
  });

  test('cancelar pide confirmación y, al descartar, el proyecto queda sin nada guardado', async ({
    page,
    context,
  }) => {
    await useFakeWhisper(context, { windowDelayMs: 400 });
    await analyze(page, SAMPLE_11MIN);
    await expect(page.getByText(/Audio transcrito:/)).toBeVisible({ timeout: 60_000 });

    await page.getByRole('button', { name: 'Cancelar' }).click();
    const dialog = page.getByRole('dialog', { name: '¿Descartar lo avanzado?' });
    await expect(dialog).toBeVisible();
    // Primero se puede arrepentir: "Cancelar" del diálogo no descarta nada y el trabajo sigue.
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('progressbar', { name: 'Progreso total' })).toBeVisible();

    await page.getByRole('button', { name: 'Cancelar' }).click();
    await dialog.getByRole('button', { name: 'Descartar', exact: true }).click();

    await expect(page.getByRole('button', { name: 'Empezar' })).toBeVisible();
    await expect(page.getByText(/Ya hay trabajo guardado/)).toBeHidden();
    await expect(page.getByRole('button', { name: 'Descartar lo avanzado' })).toBeHidden();
  });

  test('salir de la pantalla pausa el trabajo y la pantalla de ideas ofrece reanudarlo', async ({
    page,
    context,
  }) => {
    await useFakeWhisper(context, { windowDelayMs: 350 });
    await analyze(page, SAMPLE_11MIN);
    await expect(page.getByText(/Audio transcrito: 00:0[6-9]:/)).toBeVisible({ timeout: 60_000 });

    await page.getByRole('link', { name: 'Volver al proyecto' }).click();
    await expect(page).toHaveURL(/\/app\/p\/[^/]+$/);
    await expect(page.getByText('Todavía no hay transcripción')).toBeVisible();
    await expect(
      page.getByText(/Hay trabajo guardado: 3 de 3 bloques de audio y 1 transcritos/),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Reanudar la transcripción' }).click();
    await expect(page).toHaveURL(/\/procesando$/);
    await expect(page.getByText(/Ya hay trabajo guardado/)).toBeVisible();
  });

  test('al recargar la página ofrece reanudar SIN volver a elegir el video: el audio ya está guardado', async ({
    page,
    context,
  }) => {
    await useFakeWhisper(context, { windowDelayMs: 350 });
    await analyze(page, SAMPLE_11MIN);
    await expect(page.getByText(/Audio transcrito: 00:0[6-9]:/)).toBeVisible({ timeout: 60_000 });

    await page.reload();
    await expect(
      page.getByText(/Ya hay trabajo guardado: 3 de 3 bloques de audio extraídos/),
    ).toBeVisible();
    // Sin File System Access no hay archivo enlazado, pero el audio ya está extraído: no hace falta el video.
    await expect(page.getByText(/No hace falta elegir el video otra vez/)).toBeVisible();
    await expect(page.getByLabel('Elegir el video')).toBeHidden();
    const resume = page.getByRole('button', { name: 'Reanudar' });
    await expect(resume).toBeEnabled();

    await resume.click();
    await expect(page).toHaveURL(/\/app\/p\/[^/]+$/, { timeout: 90_000 });
    await expect(ideaCards(page).first()).toBeVisible();
    await expect(page.getByText(/ideas encontradas en 11 min/)).toBeVisible();
  });
});

test.describe('motor y errores', () => {
  test('un motor remoto que aún no existe se explica y se puede cambiar a Whisper local', async ({
    page,
    context,
  }) => {
    await useFakeWhisper(context);
    await analyze(page, SAMPLE_30S, 'Groq (envía el audio a Groq)');

    await expect(
      page.getByText(/Este motor de transcripción \(Groq u OpenAI\) todavía no está disponible/),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Usar Whisper local' }).click();
    await page.getByRole('button', { name: /^(Reintentar|Empezar)$/ }).click();
    await expect(page).toHaveURL(/\/app\/p\/[^/]+$/, { timeout: 60_000 });
  });

  test('un video SIN audio se explica en palabras simples y deja elegir otro archivo', async ({
    page,
    context,
  }) => {
    await useFakeWhisper(context);
    await analyze(page, SAMPLE_MUTE);
    await expect(page.getByRole('heading', { name: 'No se pudo terminar' })).toBeVisible();
    await expect(
      page.getByText('Este archivo no tiene audio, así que no hay nada que transcribir.'),
    ).toBeVisible();
    await expect(page.getByLabel('Elige otro archivo')).toBeVisible();
    // Nada quedó a medias: no se creó audio ni transcripción para ese proyecto.
    await expect(page.getByText(/Ya hay trabajo guardado/)).toBeHidden();
    await expectNoAxeViolations(page);
  });

  test('un archivo roto se rechaza ya en el formulario, sin crear un proyecto', async ({
    page,
  }) => {
    await page.goto('/app/nuevo');
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: 'roto.mp4',
        mimeType: 'video/mp4',
        buffer: Buffer.from('esto no es un video '.repeat(100)),
      });
    await expect(page.getByText('Leyendo el archivo…')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Analizar' })).toBeDisabled();
  });
});

test.describe('seguridad y accesibilidad', () => {
  test('la página está aislada entre orígenes y no hay violaciones de CSP al procesar', async ({
    page,
    context,
  }) => {
    await useFakeWhisper(context);
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(message.text());
    });
    page.on('pageerror', (error) => problems.push(error.message));

    await analyze(page, SAMPLE_11MIN);
    expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
    await expect(page).toHaveURL(/\/app\/p\/[^/]+$/, { timeout: 60_000 });
    expect(
      problems.filter((text) => /Content Security Policy|Refused to|CORS|COEP|blocked/i.test(text)),
    ).toEqual([]);
  });

  test('cumple accesibilidad en reposo, trabajando, con error y en tema claro', async ({
    page,
    context,
  }) => {
    // Sin animaciones: al cambiar de tema, axe mediría colores a mitad de la transición.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await useFakeWhisper(context, { windowDelayMs: 500 });
    await analyze(page, SAMPLE_11MIN);
    await expect(page.getByText(/Audio transcrito:/)).toBeVisible({ timeout: 60_000 });
    await expectNoAxeViolations(page); // trabajando

    await page.getByRole('button', { name: 'Pausar y continuar después' }).click();
    await expect(page.getByText('En pausa.')).toBeVisible();
    await page.reload();
    await expect(page.getByText(/Ya hay trabajo guardado/)).toBeVisible();
    await expectNoAxeViolations(page); // en reposo con trabajo guardado (sin pedir el archivo)

    // Con error: un proyecto creado con un video al que se le da otro (otro tamaño).
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').first().setInputFiles(SAMPLE_30S);
    await page.getByRole('button', { name: 'Crear sin transcribir' }).click();
    await page.getByRole('link', { name: 'Transcribir con Whisper' }).click();
    // Hay que esperar a la pantalla nueva: la anterior también tiene un campo "Elegir el video".
    await expect(page).toHaveURL(/\/procesando$/);
    await page.getByLabel('Elegir el video').setInputFiles(SAMPLE_11MIN);
    await page.getByRole('button', { name: 'Empezar' }).click();
    await expect(page.getByText(/Este no es el archivo/)).toBeVisible();
    await expectNoAxeViolations(page); // con error

    await page.getByRole('button', { name: 'Cambiar a tema claro' }).click();
    await expectNoAxeViolations(page); // tema claro
  });

  test('en móvil no hay desbordamiento horizontal', async ({ page, context }) => {
    await useFakeWhisper(context, { windowDelayMs: 500 });
    await page.setViewportSize({ width: 375, height: 740 });
    await analyze(page, SAMPLE_11MIN);
    await expect(page.getByText(/Audio transcrito:/)).toBeVisible({ timeout: 60_000 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
