// Prueba con el MODELO REAL de Whisper, en la aplicación real (sin ningún doble). Es opcional porque descarga ~82 MB
// de Hugging Face en cada ejecución (el navegador de Playwright empieza sin caché) y tarda varios minutos:
//
//   TIJO_E2E_WHISPER=1    npm run test:e2e -- tests/e2e/whisper.spec.ts     (60 s de voz, ~2 min)
//   TIJO_E2E_WHISPER=long npm run test:e2e -- tests/e2e/whisper.spec.ts     (además, 5 min de voz, ~5 min)
//
// Las muestras con voz sintética y el texto que dicen (con el inicio real de cada palabra) se generan con
// `node scripts/make-speech-sample.mjs` (solo Windows). La voz sintética es más limpia que una voz real: estos
// números son una cota optimista, no una promesa.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const mode = process.env.TIJO_E2E_WHISPER;
const root = resolve(import.meta.dirname, '../../..');

test.skip(
  mode !== '1' && mode !== 'long',
  'Prueba con el modelo real: descarga ~82 MB. Actívala con TIJO_E2E_WHISPER=1 (o "long").',
);
test.describe.configure({ timeout: 1_200_000, mode: 'serial' });

type Truth = { duration: number; words: { text: string; start: number }[] };
type StoredWord = { text: string; start: number; end: number };
type StoredTranscript = { language: string; provider: string; words: StoredWord[] };

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

type Token = { key: string; start: number };

/** Distancia de edición entre dos listas de palabras, y los pares que coinciden exactamente. */
function align(reference: Token[], hypothesis: Token[]) {
  const rows = reference.length;
  const cols = hypothesis.length;
  const d = Array.from({ length: rows + 1 }, () => new Array<number>(cols + 1).fill(0));
  for (let i = 0; i <= rows; i += 1) d[i]![0] = i;
  for (let j = 0; j <= cols; j += 1) d[0]![j] = j;
  for (let i = 1; i <= rows; i += 1) {
    for (let j = 1; j <= cols; j += 1) {
      const cost = reference[i - 1]!.key === hypothesis[j - 1]!.key ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
    }
  }
  const pairs: [Token, Token][] = [];
  let i = rows;
  let j = cols;
  while (i > 0 && j > 0) {
    const cost = reference[i - 1]!.key === hypothesis[j - 1]!.key ? 0 : 1;
    if (d[i]![j] === d[i - 1]![j - 1]! + cost) {
      if (cost === 0) pairs.push([reference[i - 1]!, hypothesis[j - 1]!]);
      i -= 1;
      j -= 1;
    } else if (d[i]![j] === d[i - 1]![j]! + 1) {
      i -= 1;
    } else {
      j -= 1;
    }
  }
  return { distance: d[rows]![cols]!, pairs };
}

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))] ?? Number.NaN;
};

/** Lo que Tijo dejó guardado: las palabras de la transcripción del único proyecto del navegador. */
async function storedTranscript(page: Page): Promise<StoredTranscript> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolveDb, rejectDb) => {
      const request = indexedDB.open('tijo');
      request.onsuccess = () => resolveDb(request.result);
      request.onerror = () => rejectDb(new Error(String(request.error)));
    });
    const rows = await new Promise<
      { parsed?: { language: string; provider: string; segments: { words: StoredWord[] }[] } }[]
    >((resolveRows, rejectRows) => {
      const query = db.transaction('transcripts').objectStore('transcripts').getAll();
      query.onsuccess = () => resolveRows(query.result);
      query.onerror = () => rejectRows(new Error(String(query.error)));
    });
    db.close();
    const parsed = rows[0]?.parsed;
    return {
      language: parsed?.language ?? '',
      provider: parsed?.provider ?? '',
      words: (parsed?.segments ?? []).flatMap((segment) => segment.words),
    };
  });
}

/** Textos del formulario en cada idioma de la interfaz (la prueba cruza idioma de audio e idioma de interfaz). */
const UI = {
  es: { name: 'Nombre del proyecto', analyze: 'Analizar' },
  en: { name: 'Project name', analyze: 'Analyze' },
} as const;
type UiLocale = keyof typeof UI;

async function transcribe(page: Page, sample: string, ui: UiLocale) {
  // El idioma de la interfaz se guarda en localStorage (ver ui/state/preferences.ts).
  await page.addInitScript((locale) => localStorage.setItem('tijo.locale', locale), ui);
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));

  await page.goto('/app/nuevo');
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles(resolve(root, `samples/${sample}.mp4`));
  await expect(page.getByLabel(UI[ui].name)).toHaveValue(sample);
  await page.getByRole('button', { name: UI[ui].analyze }).click();
  await expect(page).toHaveURL(/\/procesando$/);
  // Descarga del modelo, transcripción y búsqueda de ideas, de verdad. La pantalla termina sola.
  await expect(page).toHaveURL(/\/app\/p\/[^/]+$/, { timeout: 1_100_000 });
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  return { ...(await storedTranscript(page)), problems };
}

async function measure(page: Page, sample: string, ui: UiLocale = 'es') {
  const truth = JSON.parse(
    readFileSync(resolve(root, `samples/${sample}.truth.json`), 'utf8'),
  ) as Truth;
  const { words, language, provider, problems } = await transcribe(page, sample, ui);

  const reference: Token[] = truth.words.flatMap((word) =>
    normalize(word.text).map((key) => ({ key, start: word.start })),
  );
  const hypothesis: Token[] = words.flatMap((word) =>
    normalize(word.text).map((key) => ({ key, start: word.start })),
  );
  const { distance, pairs } = align(reference, hypothesis);
  const errors = pairs.map(([ref, hyp]) => hyp.start - ref.start);
  const result = {
    sample,
    referenceWords: reference.length,
    hypothesisWords: hypothesis.length,
    wer: distance / reference.length,
    ui,
    language,
    provider,
    medianStartError: percentile(errors, 0.5),
    p90AbsStartError: percentile(errors.map(Math.abs), 0.9),
    problems,
  };
  console.log(`MEDICION ${JSON.stringify(result)}`);
  return result;
}

const SAMPLE_60S = resolve(root, 'samples/speech-60s.mp4');
const SAMPLE_5MIN = resolve(root, 'samples/speech-5min.mp4');

test('60 s de voz: pocas palabras erróneas y tiempos por palabra fiables (Whisper base, CPU)', async ({
  page,
}) => {
  test.skip(
    !existsSync(SAMPLE_60S),
    'Falta samples/speech-60s.mp4 (node scripts/make-speech-sample.mjs).',
  );
  const result = await measure(page, 'speech-60s');

  // Idioma "Autodetectar" (el predeterminado): el modelo tiene que reconocer el español por sí solo.
  expect(result.language).toBe('es');
  expect(result.provider).toBe('local-whisper-base');
  expect(result.hypothesisWords).toBeGreaterThan(result.referenceWords * 0.85);
  expect(result.wer).toBeLessThan(0.2); // medido: ~0,10
  // Con la corrección de retraso de `base` el inicio de cada palabra cae casi donde empieza a sonar.
  expect(Math.abs(result.medianStartError)).toBeLessThan(0.1);
  expect(result.p90AbsStartError).toBeLessThan(0.3);
  // Sin errores de CSP, de CORS ni de COEP al cargar los workers, ONNX Runtime y el modelo.
  expect(
    result.problems.filter((text) =>
      /Content Security Policy|Refused to|CORS|COEP|CORP|blocked/i.test(text),
    ),
  ).toEqual([]);
});

test('5 min de voz (dos bloques): sin huecos ni palabras repetidas en el corte', async ({
  page,
}) => {
  test.skip(mode !== 'long', 'Solo con TIJO_E2E_WHISPER=long (tarda ~5 min).');
  test.skip(
    !existsSync(SAMPLE_5MIN),
    'Falta samples/speech-5min.mp4 (node scripts/make-speech-sample.mjs).',
  );
  const result = await measure(page, 'speech-5min');

  expect(result.wer).toBeLessThan(0.15); // medido: ~0,065
  expect(Math.abs(result.medianStartError)).toBeLessThan(0.1);
  expect(result.p90AbsStartError).toBeLessThan(0.3);
  expect(result.hypothesisWords).toBeGreaterThan(result.referenceWords * 0.9);
  expect(result.hypothesisWords).toBeLessThan(result.referenceWords * 1.1);
});

// El idioma tiene que venir del MODELO, no del idioma de la interfaz: si la detección devolviera `null`, el
// respaldo (idioma de la interfaz) daría el idioma equivocado en estas dos pruebas y fallarían. (Con voz en
// español y la interfaz en español, un respaldo silencioso daría el mismo resultado que una detección correcta.)
const SAMPLE_EN = resolve(root, 'samples/speech-en-60s.mp4');

test('el idioma lo detecta el modelo: voz en ESPAÑOL con la interfaz en INGLÉS', async ({
  page,
}) => {
  test.skip(
    !existsSync(SAMPLE_60S),
    'Falta samples/speech-60s.mp4 (node scripts/make-speech-sample.mjs).',
  );
  const result = await measure(page, 'speech-60s', 'en');
  expect(result.language).toBe('es');
  expect(result.wer).toBeLessThan(0.2);
});

test('el idioma lo detecta el modelo: voz en INGLÉS con la interfaz en ESPAÑOL', async ({
  page,
}) => {
  test.skip(
    !existsSync(SAMPLE_EN),
    'Falta samples/speech-en-60s.mp4 (node scripts/make-speech-sample.mjs).',
  );
  const result = await measure(page, 'speech-en-60s', 'es');
  expect(result.language).toBe('en');
  expect(result.wer).toBeLessThan(0.25);
  // Muestra FUERA de la muestra con la que se calibró la corrección del retraso (voz distinta, idioma distinto):
  // no se exige un tope fino, solo que no sea absurdo, y el número queda a la vista en el informe.
  expect(Math.abs(result.medianStartError)).toBeLessThan(0.4);
});
