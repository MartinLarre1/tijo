import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page, type Request } from '@playwright/test';

// La IA y la transcripción remota con respuestas SIMULADAS: ningún test llama a un proveedor de verdad ni usa una
// clave real. La página se sirve con sus cabeceras reales, así que también se prueba que la CSP deja salir.

const SRT = readFileSync(resolve(import.meta.dirname, '../fixtures/realistic.srt'), 'utf8');
const SAMPLE_30S = resolve(import.meta.dirname, '../../../samples/test-30s.mp4');
const KEY = 'gsk_de_mentira';
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*, authorization, content-type',
};

type Reply = { status?: number; json: unknown };
const chat = (content: unknown): Reply => ({
  json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(content) } }] },
});
const IDEAS = chat({
  ideas: [
    {
      first: 0,
      last: 5,
      title: 'Título de la IA',
      hook: '',
      why: ['Plantea un problema concreto'],
      tags: ['estudio'],
      score: 92,
    },
  ],
});
const BAD_KEY: Reply = { status: 401, json: { error: { message: 'Invalid API Key' } } };

/** Contesta por Groq. Devuelve las peticiones que salieron. */
async function mockGroq(
  context: BrowserContext,
  replies: { chat?: Reply; models?: Reply; audio?: Reply },
) {
  const sent: Request[] = [];
  await context.route('https://api.groq.com/**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    sent.push(request);
    const reply = request.url().includes('/audio/')
      ? replies.audio
      : request.url().includes('/models/')
        ? replies.models
        : replies.chat;
    const { status = 200, json } = reply ?? { status: 500, json: {} };
    return route.fulfill({ status, json, headers: CORS });
  });
  return sent;
}

async function configureGroq(page: Page) {
  await page.goto('/app/ajustes');
  await page.getByLabel('Proveedor de ideas').selectOption({ label: 'Groq' });
  await page.getByLabel('Clave de Groq').fill(KEY);
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
}

async function createFromTranscript(page: Page, name: string) {
  await page.goto('/app/nuevo');
  await page.getByRole('button', { name: 'Transcripción' }).click();
  await page.getByLabel('Transcripción', { exact: true }).fill(SRT);
  await page.getByLabel('Nombre del proyecto').fill(name);
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

const cards = (page: Page) => page.locator('ol[aria-label="Ideas del video"] > li');

async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([]);
}

test('ajustes: elegir modelo y probar la conexión, bien y mal', async ({ page, context }) => {
  const replies = { models: BAD_KEY };
  const sent = await mockGroq(context, replies);
  await page.goto('/app/ajustes');
  await expect(page.getByLabel('Modelo de Groq para las ideas')).toHaveCount(0);
  await page.getByLabel('Clave de Groq').fill(KEY);
  await page.getByLabel('Modelo de Groq para las ideas').selectOption({ label: 'GPT-OSS 20B' });
  const testButton = page.getByRole('button', { name: 'Probar conexión con Groq' });
  await testButton.click();
  await expect(page.getByText(/El proveedor rechazó la clave/)).toBeVisible();
  await expectNoAxeViolations(page);

  replies.models = { json: { id: 'openai/gpt-oss-20b' } };
  await testButton.click();
  await expect(page.getByText(/Groq respondió bien/)).toBeVisible();
  expect(sent.at(-1)?.url()).toBe('https://api.groq.com/openai/v1/models/openai/gpt-oss-20b');

  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Modelo de Groq para las ideas')).toHaveValue('openai/gpt-oss-20b');
});

test('un proyecto con IA muestra sus ideas y solo envía texto a ese proveedor', async ({
  page,
  context,
}) => {
  const sent = await mockGroq(context, { chat: IDEAS });
  await configureGroq(page);
  await createFromTranscript(page, 'Con IA');
  await expect(cards(page)).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 3, name: 'Título de la IA' })).toBeVisible();
  await expect(page.getByText('Plantea un problema concreto')).toBeVisible();

  expect(sent).toHaveLength(1);
  expect(sent[0]?.headers().authorization).toBe(`Bearer ${KEY}`);
  const body = sent[0]?.postData() ?? '';
  expect(body).toContain('<transcripcion>');
  expect(body).not.toContain('Con IA'); // ni el nombre del proyecto
  await expectNoAxeViolations(page);

  // Mover la sensibilidad volvería a costar: se pregunta, y cancelar deja las ideas como estaban.
  await page
    .getByLabel(/ideas muy buenas|Sensibilidad|Cuántas/i)
    .first()
    .fill('4');
  const dialog = page.getByRole('dialog', { name: '¿Pedir ideas a Groq?' });
  await expect(dialog).toContainText(/unos [\d.,]+ tokens/);
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(cards(page)).toHaveCount(1);
  expect(sent).toHaveLength(1);
});

test('si la clave no sirve, usa las reglas y lo explica', async ({ page, context }) => {
  await mockGroq(context, { chat: BAD_KEY });
  await configureGroq(page);
  await createFromTranscript(page, 'Clave mala');
  const alert = page.getByRole('alert').filter({ hasText: 'No se pudo usar la IA' });
  await expect(alert).toContainText('El proveedor rechazó la clave');
  await expect(alert.getByRole('link', { name: 'Ajustes' })).toBeVisible();
  await expect(cards(page).nth(1)).toBeVisible();
});

test('pasar un proyecto de reglas a IA: pregunta, y si falla conserva las ideas', async ({
  page,
  context,
}) => {
  const replies = { chat: BAD_KEY };
  const sent = await mockGroq(context, replies);
  await createFromTranscript(page, 'De reglas a IA');
  await expect(cards(page).nth(1)).toBeVisible();
  const before = await cards(page).count();

  // Sin clave: dice qué falta y no toca nada.
  await page.getByRole('button', { name: 'Buscar con IA' }).click();
  await expect(page.getByText(/Falta elegir un proveedor de IA/)).toBeVisible();
  await expect(cards(page)).toHaveCount(before);

  const url = page.url();
  await configureGroq(page);
  await page.goto(url);
  await page.getByRole('button', { name: 'Buscar con IA' }).click();
  const dialog = page.getByRole('dialog', { name: '¿Pedir ideas a Groq?' });
  await expect(dialog).toContainText('Costo aproximado');
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await expect(page.getByText(/Análisis cancelado/)).toBeVisible();
  expect(sent).toHaveLength(0);

  await page.getByRole('button', { name: 'Buscar con IA' }).click();
  await dialog.getByRole('button', { name: 'Enviar el texto' }).click();
  await expect(page.getByText(/Tus ideas siguen como estaban/)).toBeVisible();
  await expect(cards(page)).toHaveCount(before);

  replies.chat = IDEAS;
  await page.getByRole('button', { name: 'Buscar con IA' }).click();
  await dialog.getByRole('button', { name: 'Enviar el texto' }).click();
  await expect(page.getByRole('heading', { level: 3, name: 'Título de la IA' })).toBeVisible();
  await page.getByRole('button', { name: 'Usar reglas locales' }).click();
  await expect(cards(page)).toHaveCount(before);
});

test.describe('transcribir con Groq', () => {
  test.skip(!existsSync(SAMPLE_30S), 'Hace falta ffmpeg para generar el video de prueba.');

  const sentence = 'Este es un consejo muy claro para grabar mejor tus videos.';
  const words = Array.from({ length: 7 }, () => sentence.split(' '))
    .flat()
    .map((word, i) => ({ word: word.replace(/\W/g, ''), start: i * 0.38, end: i * 0.38 + 0.3 }));
  const AUDIO: Reply = {
    json: { text: Array(7).fill(sentence).join(' '), language: 'Spanish', words },
  };

  async function analyze(page: Page) {
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').first().setInputFiles(SAMPLE_30S);
    await expect(page.getByLabel('Nombre del proyecto')).toHaveValue(/test-/);
    await page.getByLabel('Motor de transcripción').selectOption('groq');
    await page.getByLabel(/Sin IA: reglas locales/).check();
    await page.getByRole('button', { name: 'Analizar' }).click();
  }
  const consent = (page: Page) => page.getByRole('dialog', { name: '¿Enviar el audio a Groq?' });

  test('pide permiso la primera vez, transcribe y no vuelve a preguntar', async ({
    page,
    context,
  }) => {
    const sent = await mockGroq(context, { audio: AUDIO });
    await configureGroq(page);
    await analyze(page);
    await expect(consent(page)).toBeVisible();
    await expect(page.getByText(/su audio sí: se envía a Groq/)).toBeVisible();
    await expect(page.getByText(/todo se procesa en tu equipo/)).toHaveCount(0);
    await expectNoAxeViolations(page);
    await consent(page).getByRole('button', { name: 'Cancelar' }).click();
    expect(sent).toHaveLength(0); // sin permiso no salió nada

    await page.getByRole('button', { name: 'Empezar' }).click();
    await consent(page).getByRole('button', { name: 'Enviar el audio' }).click();
    await expect(page).toHaveURL(/\/app\/p\/[^/]+$/, { timeout: 30_000 });
    await expect(cards(page).first()).toBeVisible();
    expect(sent.length).toBeGreaterThan(0);

    await analyze(page);
    await expect(page).toHaveURL(/\/app\/p\/[^/]+$/, { timeout: 30_000 });
    await expect(cards(page).first()).toBeVisible();
  });

  test('un fallo del servicio se explica y se puede seguir en local', async ({ page, context }) => {
    await mockGroq(context, {
      audio: { status: 429, json: { error: { message: 'Please try again in 25m10s.' } } },
    });
    await configureGroq(page);
    await analyze(page);
    await consent(page).getByRole('button', { name: 'Enviar el audio' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Llegaste al límite de uso del proveedor');
    await expect(alert.getByRole('button', { name: 'Usar Whisper local' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
});
