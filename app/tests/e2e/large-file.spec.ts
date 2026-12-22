// ONNX Runtime llega en trozos (pesa más que el máximo por archivo del alojamiento). Aquí se prueba con el worker de
// verdad y el navegador de verdad, pero sin bajar el modelo: Hugging Face queda cortado. La transcripción completa con
// el archivo unido la prueba whisper.spec.ts.

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SAMPLE_30S = resolve(import.meta.dirname, '../../../samples/test-30s.mp4');
const PART = /\/assets\/ort-wasm[^/]*\.\d+-\d+\.[0-9a-f]+\.wasm$/;

test.skip(!existsSync(SAMPLE_30S), 'Hace falta ffmpeg para generar los videos de prueba.');
test.describe.configure({ timeout: 90_000 });

async function analyze(page: Page) {
  await page.goto('/app/nuevo');
  await page.locator('input[type="file"]').first().setInputFiles(SAMPLE_30S);
  await expect(page.getByLabel('Nombre del proyecto')).toHaveValue(/test-/);
  await page.getByRole('button', { name: 'Analizar' }).click();
}

/** Archivos unidos que quedaron guardados en el navegador: nombre y tamaño. */
const saved = (page: Page) =>
  page.evaluate(async () => {
    if (!(await caches.has('tijo-large-files'))) return [];
    const cache = await caches.open('tijo-large-files');
    return Promise.all(
      (await cache.keys()).map(async (request) => ({
        name: new URL(request.url).pathname.slice(1),
        size: (await (await cache.match(request))!.arrayBuffer()).byteLength,
      })),
    );
  });

const WHOLE = [{ name: 'ort-wasm-simd-threaded.asyncify.wasm', size: 26_861_777 }];

test('los trozos se sirven bien, se unen y quedan guardados para la próxima vez', async ({
  page,
  context,
}) => {
  await context.route('https://huggingface.co/**', (route) => route.abort());
  const problems: string[] = [];
  page.on('console', (message) => {
    if (/Content Security Policy|COEP|CORP/i.test(message.text())) problems.push(message.text());
  });
  const parts = new Map<string, Record<string, string>>();
  context.on('response', (response) => {
    if (PART.test(response.url())) parts.set(response.url(), response.headers());
  });
  await analyze(page);
  await expect.poll(() => saved(page), { timeout: 60_000 }).toEqual(WHOLE);
  expect(parts.size).toBe(2);
  for (const headers of parts.values()) {
    expect(headers['content-type']).toBe('application/wasm');
    expect(headers['cache-control']).toContain('immutable');
  }

  // Al recargar sale de lo guardado: no vuelve a pedir los trozos.
  parts.clear();
  const asksForModel = context.waitForEvent('request', (r) => r.url().includes('huggingface.co'));
  await analyze(page);
  await asksForModel;
  expect(parts.size).toBe(0);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(problems).toEqual([]);
});

test('si un trozo responde con el HTML de la SPA, se recupera solo', async ({ page, context }) => {
  await context.route('https://huggingface.co/**', (route) => route.abort());
  let served = 0;
  await context.route(PART, (route) =>
    served++ === 0
      ? route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' })
      : route.continue(),
  );
  await analyze(page);
  await expect.poll(() => saved(page), { timeout: 60_000 }).toEqual(WHOLE);
  expect(served).toBe(3);
});
