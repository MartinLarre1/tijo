// Clips MP4 con ffmpeg.wasm de verdad, en el navegador de verdad. Lo que sale se mide con ffprobe, por fuera de la app.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { unzipSync } from 'fflate';
import { useFakeWhisper } from './helpers/fake-whisper';

const fixtures = resolve(import.meta.dirname, '../fixtures');
const SAMPLE_30S = resolve(import.meta.dirname, '../../../samples/test-30s.mp4'); // 640×360, 25 fps

test.skip(!existsSync(SAMPLE_30S), 'Hace falta ffmpeg para generar los videos de prueba.');
test.describe.configure({ timeout: Number(process.env.RENDER_TIMEOUT ?? 180_000) });

type Probe = {
  format: { duration: string };
  streams: {
    codec_type: string;
    codec_name: string;
    width?: number;
    height?: number;
    avg_frame_rate: string;
    pix_fmt?: string;
    sample_rate?: string;
    channels?: number;
    duration: string;
  }[];
};
function probe(path: string) {
  const json = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path],
    { encoding: 'utf8' },
  );
  const { format, streams } = JSON.parse(json) as Probe;
  return {
    duration: Number(format.duration),
    video: streams.find((s) => s.codec_type === 'video')!,
    audio: streams.find((s) => s.codec_type === 'audio'),
  };
}
/** Volumen medio en dB (un audio mudo da −91). ffmpeg lo escribe por la salida de errores. */
function volume(path: string): number {
  const args = ['-hide_banner', '-i', path, '-af', 'volumedetect', '-vn', '-f', 'null', '-'];
  const { stderr } = spawnSync('ffmpeg', args, { encoding: 'utf8' });
  return Number(/mean_volume: (-?[\d.]+) dB/.exec(stderr)?.[1] ?? -Infinity);
}

/** Proyecto con el video de 30 s y ideas de 10 a 15 s; elige `count` y abre Exportar. */
async function openExport(page: Page, context: BrowserContext, count: number) {
  await useFakeWhisper(context);
  await page.goto('/app/nuevo');
  await page.locator('input[type="file"]').first().setInputFiles(SAMPLE_30S);
  await page.getByLabel('Mínimo (s)').fill('10');
  await page.getByLabel('Máximo (s)').fill('15');
  await page.getByRole('button', { name: 'Analizar' }).click();
  await expect(page).toHaveURL(/\/app\/p\/[^/]+$/, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Cambiar transcripción' }).click();
  const dialog = page.getByRole('dialog', { name: 'Añadir transcripción' });
  await dialog.getByLabel('Elegir archivo').setInputFiles(resolve(fixtures, 'transcript-30s.srt'));
  await dialog.getByRole('button', { name: 'Importar y buscar ideas' }).click();
  const pick = page.getByRole('button', { name: /^Para exportar:/ });
  await expect(pick.first()).toBeVisible();
  for (let i = 0; i < count; i++) await pick.nth(i).click();
  await page.getByRole('link', { name: `Exportar (${count})` }).click();
  await expect(page.getByRole('heading', { name: 'Clips MP4' })).toBeVisible();
  // Con setInputFiles el navegador no recuerda el archivo: la pantalla pide elegirlo otra vez.
  await page.locator('#video-pick').setInputFiles(SAMPLE_30S);
}

async function save(page: Page, testInfo: TestInfo, button: RegExp, file: string) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: button }).click(),
  ]);
  const path = testInfo.outputPath(file);
  await download.saveAs(path);
  return { path, name: download.suggestedFilename() };
}

test('un clip preciso: tamaño vertical, duración justa, audio, y se reproduce', async ({
  page,
  context,
}, testInfo) => {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  await openExport(page, context, 1);
  await page.getByRole('button', { name: 'Crear el clip', exact: true }).click();
  await expect(page.getByText(/listo, .* tardó/)).toBeVisible({ timeout: 150_000 });
  testInfo.annotations.push({
    type: 'tiempo',
    description: await page.getByText(/listo, .* tardó/).innerText(),
  });
  await page.screenshot({ path: testInfo.outputPath('listo.png'), fullPage: true });

  const { path, name } = await save(page, testInfo, /^Descargar .*\.mp4$/, 'clip.mp4');
  expect(name).toMatch(/_01_.*\.mp4$/);
  const { duration, video, audio } = probe(path);
  expect(video).toMatchObject({ codec_name: 'h264', width: 1080, height: 1920 });
  expect(video).toMatchObject({ avg_frame_rate: '25/1', pix_fmt: 'yuv420p' });
  expect(audio).toMatchObject({ codec_name: 'aac', sample_rate: '48000', channels: 2 });
  expect(duration).toBeGreaterThan(9.9);
  expect(duration).toBeLessThan(15.2);
  expect(Math.abs(Number(video.duration) - Number(audio!.duration))).toBeLessThan(0.1);
  expect(volume(path)).toBeGreaterThan(-60);

  const played = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const element = document.createElement('video');
    element.muted = true;
    element.src = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
    await element.play();
    await new Promise((done) => setTimeout(done, 1000));
    return { time: element.currentTime, width: element.videoWidth, height: element.videoHeight };
  }, readFileSync(path).toString('base64'));
  expect(played.time).toBeGreaterThan(0.4);
  expect(played).toMatchObject({ width: 1080, height: 1920 });
  expect(problems).toEqual([]);
});

test('un lote: cancelar conserva lo hecho, se retoma lo que falta y el .zip trae todos', async ({
  page,
  context,
}, testInfo) => {
  await openExport(page, context, 2);
  await page.getByLabel('Resolución').selectOption('720');
  await page.getByRole('button', { name: 'Crear los 2 clips' }).click();
  await expect(page.getByLabel('Resolución')).toBeDisabled();
  await expect(page.getByText(/listo, .* tardó/)).toHaveCount(1, { timeout: 90_000 });
  await expect(page.getByText(/ · [1-9]\d? %$/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Cancelar', exact: true }).first().click();
  await expect(page.getByText(/^Cancelado\./)).toBeVisible();
  await expect(page.getByText(/listo, .* tardó/)).toHaveCount(1);
  await expect(page.getByLabel('Resolución')).toBeEnabled();

  // Salir con un clip sin descargar pide confirmación.
  await page.getByRole('link', { name: 'Volver a las ideas' }).click();
  const leave = page.getByRole('dialog', { name: '¿Salir sin los clips?' });
  await expect(leave).toBeVisible();
  await leave.getByRole('button', { name: 'Cancelar' }).click();

  await page.getByRole('button', { name: 'Crear el clip', exact: true }).click();
  await expect(page.getByText(/listo, .* tardó/)).toHaveCount(2, { timeout: 90_000 });

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  const { path, name } = await save(page, testInfo, /Descargar los 2 clips/, 'clips.zip');
  expect(name).toMatch(/_clips\.zip$/);
  const entries = Object.entries(unzipSync(new Uint8Array(readFileSync(path))));
  expect(entries).toHaveLength(2);
  for (const [i, [, bytes]] of entries.entries()) {
    const clip = testInfo.outputPath(`lote-${i}.mp4`);
    writeFileSync(clip, bytes);
    expect(probe(clip).video).toMatchObject({ width: 720, height: 1280 });
    expect(probe(clip).audio).toBeTruthy();
  }
  // Ya descargados: se puede salir sin preguntas.
  await page.getByRole('link', { name: 'Volver a las ideas' }).click();
  await expect(page).toHaveURL(/\/app\/p\/[^/]+$/);
});

test('modo rápido: copia el tramo con el tamaño original', async ({ page, context }, testInfo) => {
  await openExport(page, context, 1);
  await page.getByRole('radio', { name: /^Rápido/ }).check();
  await expect(page.getByLabel('Grabar los subtítulos en el video')).toHaveCount(0);
  await page.getByRole('button', { name: 'Crear el clip', exact: true }).click();
  await expect(page.getByText(/listo, .* tardó/)).toBeVisible({ timeout: 60_000 });
  const { path } = await save(page, testInfo, /^Descargar .*\.mp4$/, 'rapido.mp4');
  const { duration, video, audio } = probe(path);
  expect(video).toMatchObject({ width: 640, height: 360 });
  expect(audio).toBeTruthy();
  expect(duration).toBeGreaterThan(9.9);
  expect(duration).toBeLessThan(26); // puede empezar en el cuadro clave anterior
});

test('si el motor de varios hilos no carga, sigue con el de un hilo', async ({
  page,
  context,
}, testInfo) => {
  await openExport(page, context, 1);
  // El programa del motor multihilo llega, pero no arranca. El de un hilo, intacto. (Solo el primero usa pthreads.)
  let broken = 0;
  await context.route(/\/assets\/ffmpeg-core-[^/]+\.js$/, async (route) => {
    const response = await route.fetch();
    if (!(await response.text()).includes('pthread')) return route.fulfill({ response });
    broken++;
    await route.fulfill({ response, body: 'throw new Error("roto");' });
  });
  await page.getByLabel('Resolución').selectOption('720');
  await page.getByRole('button', { name: 'Crear el clip', exact: true }).click();
  await expect(page.getByText(/listo, .* tardó/)).toBeVisible({ timeout: 150_000 });
  expect(broken).toBeGreaterThan(0);
  await expect(page.getByText(/solo puede usar un hilo/)).toBeVisible();
  const { path } = await save(page, testInfo, /^Descargar .*\.mp4$/, 'un-hilo.mp4');
  expect(probe(path).video).toMatchObject({ width: 720, height: 1280 });
});

test('diagnóstico: la prueba de ffmpeg.wasm codifica un segundo', async ({ page }) => {
  await page.goto('/ayuda/diagnostico');
  await page.getByRole('button', { name: 'Probar: ffmpeg.wasm' }).click();
  await expect(page.getByText(/^Funciona \(varios hilos, /)).toBeVisible({ timeout: 60_000 });
});
