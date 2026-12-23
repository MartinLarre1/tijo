import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const root = resolve(import.meta.dirname, '../../..');
const fixtures = resolve(import.meta.dirname, '../fixtures');
// Los videos sintéticos los genera tests/e2e/global-setup.ts (una vez, antes de todos los tests).
const SAMPLE_30S = resolve(root, 'samples/test-30s.mp4');
const SRT_3MIN = readFileSync(resolve(fixtures, 'realistic.srt'), 'utf8');
const SRT_30S_PATH = resolve(fixtures, 'transcript-30s.srt');

const TITLE_QUESTION = '¿Sabes cuál es el error más común al montar un estudio en casa?';
const TITLE_SCRIPT = 'Un guion corto de cinco puntos lo cambió todo';
const CANCELLED =
  'Análisis cancelado. No se cambió nada: tus ideas y tu transcripción siguen como estaban.';

/** Todas las tarjetas de idea (solo las de primer nivel, no los <li> de razones y etiquetas). */
const cards = (page: Page): Locator => page.locator('ol[aria-label="Ideas del video"] > li');
const cardByTitle = (page: Page, title: string | RegExp): Locator =>
  cards(page).filter({ has: page.getByRole('heading', { level: 3, name: title }) });
const summary = (page: Page): Locator =>
  page.getByRole('status').filter({ hasText: /idea/ }).first();

async function createFromTranscript(page: Page, name: string, text = SRT_3MIN) {
  await page.goto('/app/nuevo');
  await page.getByRole('button', { name: 'Transcripción' }).click();
  const field = page.getByLabel('Transcripción', { exact: true });
  if (text.length < 20_000) {
    await field.fill(text);
  } else {
    // `fill()` inserta el texto por la vía de entrada del teclado y con cientos de KB tarda minutos; un
    // pegado real de 280 KB tarda menos de medio segundo. Esto reproduce lo que ve la aplicación.
    await field.evaluate((element, value) => {
      const area = element as HTMLTextAreaElement;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
        area,
        value,
      );
      area.dispatchEvent(new Event('input', { bubbles: true }));
    }, text);
  }
  await page.getByLabel('Nombre del proyecto').fill(name);
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

/** Proyecto de transcripción ya analizado: espera a que aparezcan las tarjetas. */
async function openAnalyzedProject(page: Page, name = 'Estudio en casa') {
  await createFromTranscript(page, name);
  await expect(cards(page).first()).toBeVisible();
}

/** El SRT de 3 minutos repetido `copies` veces con los tiempos desplazados: un "video largo" cuyo análisis tarda. */
function longSrt(copies: number): string {
  const lines = SRT_3MIN.replace(/^\uFEFF/, '').split(/\r?\n/);
  const shift = (stamp: string, offset: number) => {
    const [h = '0', m = '0', rest = '0'] = stamp.split(':');
    const [s = '0', ms = '0'] = rest.split(/[,.]/);
    const total = Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(`0.${ms}`) + offset;
    const pad = (n: number, size = 2) => String(n).padStart(size, '0');
    return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(Math.floor(total) % 60)},${pad(Math.round((total % 1) * 1000), 3)}`;
  };
  const blocks: string[] = [];
  for (let k = 0; k < copies; k += 1) {
    for (const line of lines) {
      blocks.push(
        line.replace(
          /(\d+:\d\d:\d\d[,.]\d+) --> (\d+:\d\d:\d\d[,.]\d+)/,
          (_whole, a: string, b: string) => `${shift(a, k * 222)} --> ${shift(b, k * 222)}`,
        ),
      );
    }
  }
  return blocks.join('\n');
}

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  const found = results.violations.map((v) => ({
    id: v.id,
    help: v.help,
    nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 4),
  }));
  expect(found, JSON.stringify(found, null, 2)).toEqual([]);
}

test.describe('ideas a partir de una transcripción', () => {
  test('se analiza al abrir el proyecto y propone ideas con su explicación', async ({ page }) => {
    await openAnalyzedProject(page);

    await expect(summary(page)).toHaveText(/^\d+ ideas encontradas en 3 min 39 s$/);
    const count = await cards(page).count();
    expect(count).toBeGreaterThanOrEqual(3);

    // La mejor idea (primera, por puntaje) es la única con el distintivo.
    await expect(page.getByText('Mejor idea', { exact: true })).toHaveCount(1);
    await expect(cards(page).first().getByText('Mejor idea')).toBeVisible();

    const first = cardByTitle(page, TITLE_QUESTION);
    await expect(first).toBeVisible();
    await expect(first.getByRole('img', { name: /^Puntaje \d+ de 100$/ })).toBeVisible();
    await expect(first.getByText('Por qué')).toBeVisible();
    await expect(first.getByText('Abre con una afirmación fuerte')).toBeVisible();
    await expect(first.getByText('Trae cifras concretas')).toBeVisible();
    await expect(first.getByRole('list', { name: 'Etiquetas' })).toBeVisible();
    await expect(first.getByText(/^De 00:00:\d\d a 00:00:\d\d$/)).toBeAttached();
    await expect(first.locator('mark').first()).toBeVisible();

    // Todas las tarjetas explican por qué y muestran de dónde a dónde.
    for (let i = 0; i < count; i += 1) {
      const item = cards(page).nth(i);
      await expect(item.getByRole('heading', { level: 3 })).toBeVisible();
      await expect(item.getByText('Por qué')).toBeVisible();
      await expect(item.locator('ul').first().locator('li').first()).toBeVisible();
    }
  });

  test('las acciones se guardan: favorita, para exportar, renombrar y descartar', async ({
    page,
  }) => {
    await openAnalyzedProject(page);
    const idea = cardByTitle(page, TITLE_SCRIPT);

    await idea.getByRole('button', { name: `Favorita: ${TITLE_SCRIPT}` }).click();
    await expect(idea.getByRole('button', { name: `Favorita: ${TITLE_SCRIPT}` })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await idea.getByRole('button', { name: `Para exportar: ${TITLE_SCRIPT}` }).click();
    await expect(idea.getByText('En la cola de exportación')).toBeVisible();

    await idea.getByRole('button', { name: `Renombrar: ${TITLE_SCRIPT}` }).click();
    const dialog = page.getByRole('dialog', { name: 'Renombrar la idea' });
    await expect(dialog.getByLabel('Título de la idea')).toHaveValue(TITLE_SCRIPT);
    await dialog.getByLabel('Título de la idea').fill('El guion de cinco puntos');
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(dialog).toBeHidden();
    await expect(cardByTitle(page, 'El guion de cinco puntos')).toBeVisible();

    const other = cardByTitle(page, TITLE_QUESTION);
    await other.getByRole('button', { name: `Descartar: ${TITLE_QUESTION}` }).click();
    await expect(cardByTitle(page, TITLE_QUESTION)).toHaveCount(0); // sale de la lista por defecto

    await page.reload();
    const renamed = cardByTitle(page, 'El guion de cinco puntos');
    await expect(renamed).toBeVisible();
    await expect(
      renamed.getByRole('button', { name: 'Favorita: El guion de cinco puntos' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(renamed.getByText('En la cola de exportación')).toBeVisible();
    await expect(cardByTitle(page, TITLE_QUESTION)).toHaveCount(0);

    // Lo descartado se ve en su filtro y se puede recuperar.
    await page.getByLabel('Mostrar').selectOption('discarded');
    const discarded = cardByTitle(page, TITLE_QUESTION);
    await expect(discarded).toBeVisible();
    await expect(discarded.getByText('Descartada')).toBeVisible();
    await discarded.getByRole('button', { name: `Recuperar: ${TITLE_QUESTION}` }).click();
    await expect(cardByTitle(page, TITLE_QUESTION)).toHaveCount(0);
    await page.getByLabel('Mostrar').selectOption('active');
    await expect(cardByTitle(page, TITLE_QUESTION)).toBeVisible();
  });

  test('el gancho se muestra aparte cuando el título ya no lo repite (tras renombrar)', async ({
    page,
  }) => {
    await openAnalyzedProject(page);
    // El título automático sale del gancho: no se repite el mismo texto dos veces.
    await expect(page.getByText('Gancho', { exact: true })).toHaveCount(0);

    await cardByTitle(page, TITLE_SCRIPT)
      .getByRole('button', { name: `Renombrar: ${TITLE_SCRIPT}` })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Renombrar la idea' });
    await dialog.getByLabel('Título de la idea').fill('Mi título para este clip');
    await dialog.getByRole('button', { name: 'Guardar' }).click();

    const renamed = cardByTitle(page, 'Mi título para este clip');
    await expect(renamed.getByText('Gancho', { exact: true })).toBeVisible();
    await expect(renamed.locator('q')).toHaveText(TITLE_SCRIPT + '.');
    await expect(page.getByText('Gancho', { exact: true })).toHaveCount(1);
  });

  test('filtros, orden y búsqueda', async ({ page }) => {
    await openAnalyzedProject(page);
    const total = await cards(page).count();

    // Orden por aparición: los tiempos van de menor a mayor.
    await page.getByLabel('Ordenar por').selectOption('order');
    const starts = await cards(page)
      .getByText(/^De \d\d:\d\d:\d\d a/)
      .allTextContents();
    expect(starts.length).toBe(total);
    expect([...starts].sort()).toEqual(starts);

    // Favoritas.
    await cardByTitle(page, TITLE_SCRIPT)
      .getByRole('button', { name: `Favorita: ${TITLE_SCRIPT}` })
      .click();
    await page.getByLabel('Mostrar').selectOption('favorites');
    await expect(cards(page)).toHaveCount(1);
    await expect(cardByTitle(page, TITLE_SCRIPT)).toBeVisible();
    await expect(page.getByText(`Mostrando 1 de ${total}`)).toBeVisible();
    await page.getByLabel('Mostrar').selectOption('active');

    // Etiqueta.
    await page.getByLabel('Etiqueta', { exact: true }).selectOption({ label: 'Conclusión' });
    expect(await cards(page).count()).toBeLessThan(total);
    await expect(cards(page).first().getByRole('list', { name: 'Etiquetas' })).toContainText(
      'Conclusión',
    );
    await page.getByLabel('Etiqueta', { exact: true }).selectOption({ label: 'Todas' });

    // Búsqueda: sin tildes ni mayúsculas, dentro del texto del fragmento.
    await page.getByLabel('Buscar en las ideas').fill('MICROFONO');
    await expect(cards(page).first()).toBeVisible();
    for (const text of await cards(page).allInnerTexts()) {
      expect(
        text
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, ''),
      ).toContain('microfono');
    }
    // Cada resultado enseña la coincidencia resaltada, aunque esté lejos del principio del clip.
    for (const item of await cards(page).all()) {
      await expect(
        item
          .locator('mark')
          .filter({ hasText: /micr[oó]fono/i })
          .first(),
      ).toBeVisible();
    }
    await expect(page.getByText(/^Mostrando \d+ de \d+$/)).toBeVisible();

    await page.getByLabel('Buscar en las ideas').fill('zzzzzz');
    await expect(page.getByText('Ninguna idea coincide con los filtros.')).toBeVisible();
    await page.getByRole('button', { name: 'Quitar filtros' }).click();
    await expect(cards(page)).toHaveCount(total);
  });

  test('vista de lista y de cuadrícula', async ({ page }) => {
    await openAnalyzedProject(page);
    const list = page.locator('ol[aria-label="Ideas del video"]');
    await expect(list).toHaveAttribute('data-view', 'list');
    await page.getByRole('button', { name: 'Cuadrícula' }).click();
    await expect(list).toHaveAttribute('data-view', 'grid');
    await expect(page.getByRole('button', { name: 'Cuadrícula' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: 'Lista' }).click();
    await expect(list).toHaveAttribute('data-view', 'list');
  });

  test('"pedir más ideas" añade sin quitar las que ya tenías', async ({ page }) => {
    await openAnalyzedProject(page);
    const before = await cards(page).count();
    const titles = await cards(page).getByRole('heading', { level: 3 }).allTextContents();

    await page.getByRole('button', { name: 'Pedir más ideas' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: /idea.* nuev[ao]s?\.|No encontré más/ }),
    ).toBeVisible();
    const after = await cards(page).count();
    expect(after).toBeGreaterThanOrEqual(before);
    const afterTitles = await cards(page).getByRole('heading', { level: 3 }).allTextContents();
    for (const title of titles) expect(afterTitles).toContain(title);
  });

  test('la sensibilidad rehace solo lo que no has tocado', async ({ page }) => {
    await openAnalyzedProject(page);
    const before = await cards(page).count();

    // Lo que la persona toca se conserva aunque cambie la sensibilidad.
    await cardByTitle(page, TITLE_SCRIPT)
      .getByRole('button', { name: `Favorita: ${TITLE_SCRIPT}` })
      .click();
    await cardByTitle(page, TITLE_QUESTION)
      .getByRole('button', { name: `Renombrar: ${TITLE_QUESTION}` })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Renombrar la idea' });
    await dialog.getByLabel('Título de la idea').fill('Mi título propio');
    await dialog.getByRole('button', { name: 'Guardar' }).click();

    const slider = page.getByLabel('Sensibilidad');
    await slider.fill('4');
    await expect(page.getByRole('status').filter({ hasText: 'Ideas actualizadas' })).toBeVisible();
    await expect.poll(() => cards(page).count()).toBeGreaterThan(before);

    await expect(cardByTitle(page, TITLE_SCRIPT)).toBeVisible();
    await expect(
      cardByTitle(page, TITLE_SCRIPT).getByRole('button', { name: `Favorita: ${TITLE_SCRIPT}` }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(cardByTitle(page, 'Mi título propio')).toBeVisible();

    await slider.fill('0');
    await expect(page.getByRole('status').filter({ hasText: 'Ideas actualizadas' })).toBeVisible();
    await expect.poll(() => cards(page).count()).toBeLessThan(before + 1);
    await expect(cardByTitle(page, TITLE_SCRIPT)).toBeVisible();
    await expect(cardByTitle(page, 'Mi título propio')).toBeVisible();
  });

  test('atajos de teclado: J/K, F, E, D y ?', async ({ page }) => {
    await openAnalyzedProject(page);
    const current = page.locator('ol[aria-label="Ideas del video"] button[aria-current="true"]');

    await page.keyboard.press('j');
    await expect(current).toHaveCount(1);
    const firstTitle = await current.textContent();
    await page.keyboard.press('j');
    const secondTitle = await current.textContent();
    expect(secondTitle).not.toBe(firstTitle);
    await page.keyboard.press('k');
    await expect(current).toHaveText(firstTitle ?? '');

    const active = cardByTitle(page, firstTitle ?? '');
    await page.keyboard.press('f');
    await expect(active.getByRole('button', { name: /^Favorita:/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.keyboard.press('f');
    await expect(active.getByRole('button', { name: /^Favorita:/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await page.keyboard.press('e');
    await expect(active.getByText('En la cola de exportación')).toBeVisible();
    await page.keyboard.press('e');
    await expect(active.getByText('En la cola de exportación')).toHaveCount(0);
    await page.keyboard.press('d');
    await expect(cardByTitle(page, firstTitle ?? '')).toHaveCount(0);

    await page.keyboard.press('?');
    const dialog = page.getByRole('dialog', { name: 'Atajos de teclado' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Idea siguiente')).toBeVisible();
    // Con un diálogo abierto, las letras no hacen nada a las ideas.
    await page.keyboard.press('j');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('los atajos no se activan mientras escribes en un campo', async ({ page }) => {
    await openAnalyzedProject(page);
    await page.getByLabel('Buscar en las ideas').fill('jdf');
    await expect(page.getByLabel('Buscar en las ideas')).toHaveValue('jdf');
    await expect(
      page.locator('ol[aria-label="Ideas del video"] button[aria-current="true"]'),
    ).toHaveCount(0);
  });
});

test.describe('importar y reemplazar la transcripción', () => {
  test('un proyecto sin transcripción pide una; un texto sin tiempos se rechaza sin tocar nada', async ({
    page,
  }) => {
    test.skip(!existsSync(SAMPLE_30S), 'Falta samples/test-30s.mp4 (necesita ffmpeg en el PATH)');
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').setInputFiles(SAMPLE_30S);
    await page.getByLabel('Nombre del proyecto').fill('Solo video');
    await page.getByRole('button', { name: 'Crear sin transcribir' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Solo video' })).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Todavía no hay transcripción' })).toBeVisible();
    await page.getByRole('button', { name: 'Añadir transcripción' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Añadir transcripción' });
    await dialog.getByLabel('Texto de la transcripción').fill('Esto es solo texto, sin tiempos.');
    await dialog.getByRole('button', { name: 'Importar y buscar ideas' }).click();
    await expect(dialog.getByRole('alert')).toContainText('no trae tiempos');
    await expect(dialog).toBeVisible();

    await dialog.getByLabel('Texto de la transcripción').fill('');
    await expect(dialog.getByRole('button', { name: 'Importar y buscar ideas' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Todavía no hay transcripción' })).toBeVisible();
  });

  test('reemplazar la transcripción avisa de lo que se pierde y rehace las ideas', async ({
    page,
  }) => {
    await openAnalyzedProject(page);
    await cardByTitle(page, TITLE_SCRIPT)
      .getByRole('button', { name: `Favorita: ${TITLE_SCRIPT}` })
      .click();

    await page.getByRole('button', { name: 'Cambiar transcripción' }).click();
    const dialog = page.getByRole('dialog', { name: 'Añadir transcripción' });
    await expect(dialog.getByText(/reemplaza la transcripción actual/)).toBeVisible();
    await dialog.getByLabel('Elegir archivo').setInputFiles(SRT_30S_PATH);
    await expect(dialog.getByLabel('Texto de la transcripción')).toHaveValue(
      /Sabes cuál es el error/,
    );
    await expect(dialog.getByText('Formato detectado: SRT')).toBeVisible();
    await dialog.getByRole('button', { name: 'Importar y buscar ideas' }).click();

    await expect(
      page.getByRole('status').filter({ hasText: /Transcripción importada: 8 subtítulos/ }),
    ).toBeVisible();
    await expect(cardByTitle(page, TITLE_SCRIPT)).toHaveCount(0);
    await expect(cards(page).first()).toBeVisible();
    await expect(summary(page)).toHaveText(/ideas? encontradas? en 30 s$/);
  });

  test('un análisis largo se puede cancelar y no deja ideas a medias', async ({ page }) => {
    // 3 horas de transcripción: el análisis tarda lo suficiente para poder cancelarlo.
    const long = longSrt(50);
    await createFromTranscript(page, 'Muy largo', long);

    const cancel = page.getByRole('button', { name: 'Cancelar análisis' });
    await expect(cancel).toBeVisible();
    await cancel.click();
    await expect(page.getByText(CANCELLED)).toBeVisible();
    await expect(cancel).toBeHidden();
    await expect(cards(page)).toHaveCount(0);
    await expect(summary(page)).toHaveText('Todavía no hay ideas en este proyecto');

    // Nada se guardó: la transcripción sigue sin analizar y se ofrece buscar las ideas, sin decir que ya se buscó.
    await expect(
      page.getByRole('heading', { name: 'La transcripción todavía no se analizó' }),
    ).toBeVisible();
    await expect(page.getByText('No encontramos ideas con estos ajustes')).toHaveCount(0);

    // Se puede volver a pedir y esta vez termina.
    await page.getByRole('button', { name: 'Buscar ideas' }).click();
    await expect(cards(page).first()).toBeVisible({ timeout: 60_000 });
  });
});

test.describe('un cambio de sensibilidad durante un análisis', () => {
  test('espera su turno en vez de perderse', async ({ page }) => {
    test.setTimeout(150_000);
    await createFromTranscript(page, 'Muy largo', longSrt(50));
    await expect(cards(page).first()).toBeVisible({ timeout: 90_000 });

    // Un análisis largo en curso ("pedir más") y, mientras corre, se mueve la sensibilidad.
    await page.getByRole('button', { name: 'Pedir más ideas' }).click();
    await expect(page.getByRole('button', { name: 'Cancelar análisis' })).toBeVisible();
    await page.getByLabel('Sensibilidad').fill('4');

    // Al terminar el primero se aplica el cambio: si se hubiera perdido, este mensaje no aparecería nunca.
    await expect(page.getByRole('status').filter({ hasText: 'Ideas actualizadas' })).toBeVisible({
      timeout: 120_000,
    });
  });
});

test.describe('cancelar un reemplazo de transcripción', () => {
  test('no cambia nada: las ideas, las favoritas y la transcripción siguen como estaban', async ({
    page,
  }) => {
    await openAnalyzedProject(page);
    const titles = await cards(page).getByRole('heading', { level: 3 }).allTextContents();
    const text = await summary(page).textContent();
    await cardByTitle(page, TITLE_SCRIPT)
      .getByRole('button', { name: `Favorita: ${TITLE_SCRIPT}` })
      .click();

    await page.getByRole('button', { name: 'Cambiar transcripción' }).click();
    const dialog = page.getByRole('dialog', { name: 'Añadir transcripción' });
    await dialog.getByLabel('Texto de la transcripción').evaluate((element, value) => {
      const area = element as HTMLTextAreaElement;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
        area,
        value,
      );
      area.dispatchEvent(new Event('input', { bubbles: true }));
    }, longSrt(50));
    await dialog.getByRole('button', { name: 'Importar y buscar ideas' }).click();

    const cancel = page.getByRole('button', { name: 'Cancelar análisis' });
    await expect(cancel).toBeVisible();
    await cancel.click();
    await expect(page.getByText(CANCELLED)).toBeVisible();

    // Todo igual que antes de empezar: mismas ideas, mismo resumen, la favorita sigue marcada.
    await expect(summary(page)).toHaveText(text ?? '');
    expect(await cards(page).getByRole('heading', { level: 3 }).allTextContents()).toEqual(titles);
    await expect(
      cardByTitle(page, TITLE_SCRIPT).getByRole('button', { name: `Favorita: ${TITLE_SCRIPT}` }),
    ).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(cardByTitle(page, TITLE_SCRIPT)).toBeVisible();
    await expect(summary(page)).toHaveText(text ?? '');
  });
});

test.describe('con un video (muestra de 30 s)', () => {
  test.skip(!existsSync(SAMPLE_30S), 'Falta samples/test-30s.mp4 (necesita ffmpeg en el PATH)');

  async function openVideoProject(page: Page) {
    await page.goto('/app/nuevo');
    await page.locator('input[type="file"]').setInputFiles(SAMPLE_30S);
    await page.getByLabel('Nombre del proyecto').fill('Video corto');
    await page.getByLabel('Mínimo (s)').fill('10');
    await page.getByLabel('Máximo (s)').fill('15');
    await page.getByRole('button', { name: 'Crear sin transcribir' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Video corto' })).toBeVisible();

    // Sin File System Access el navegador no recuerda el archivo: hay que elegirlo otra vez.
    await expect(page.getByText(/no guarda la ubicación de tus archivos/)).toBeVisible();
    await page.locator('#video-pick').setInputFiles(SAMPLE_30S);

    await page.getByRole('button', { name: 'Añadir transcripción' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Añadir transcripción' });
    await dialog.getByLabel('Elegir archivo').setInputFiles(SRT_30S_PATH);
    await dialog.getByRole('button', { name: 'Importar y buscar ideas' }).click();
    await expect(cards(page).first()).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.querySelector('video')?.readyState ?? 0))
      .toBeGreaterThanOrEqual(1);
  }

  const currentTime = (page: Page) =>
    page.evaluate(() => document.querySelector('video')?.currentTime ?? -1);

  test('los marcadores llevan al momento de cada idea, y la vista previa se detiene al final', async ({
    page,
  }) => {
    await openVideoProject(page);

    const markers = page
      .getByRole('group', { name: 'Ideas en la línea de tiempo' })
      .getByRole('button');
    const cardCount = await cards(page).count();
    await expect(markers).toHaveCount(cardCount);

    // Un marcador activa su idea y lleva el video a su inicio.
    const target = cards(page).nth(cardCount - 1);
    const title = (await target.getByRole('heading', { level: 3 }).textContent()) ?? '';
    const marker = page
      .getByRole('button', { name: new RegExp(`^${title.slice(0, 20)}`) })
      .filter({ hasNot: page.locator('h3') })
      .last();
    await marker.click();
    await expect(target.getByRole('button', { name: title, exact: true })).toHaveAttribute(
      'aria-current',
      'true',
    );
    const rangeText =
      (await target.getByText(/^De \d\d:\d\d:\d\d a \d\d:\d\d:\d\d$/).textContent()) ?? '';
    const [, from = '', to = ''] = /De (\d\d:\d\d:\d\d) a (\d\d:\d\d:\d\d)/.exec(rangeText) ?? [];
    const seconds = (stamp: string) => stamp.split(':').reduce((acc, n) => acc * 60 + Number(n), 0);
    await expect.poll(() => currentTime(page)).toBeGreaterThanOrEqual(seconds(from) - 1);
    await expect.poll(() => currentTime(page)).toBeLessThanOrEqual(seconds(to) + 1);

    // Vista previa: reproduce y se detiene sola al llegar al final de la idea.
    await page.evaluate(() => {
      const video = document.querySelector('video');
      if (video) video.playbackRate = 8;
    });
    await target.getByRole('button', { name: new RegExp('^Previsualizar:') }).click();
    await expect(page.getByText(/^Previsualizando:/)).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.querySelector('video')?.paused ?? false), {
        timeout: 15_000,
      })
      .toBe(true);
    await expect(page.getByText(/^Previsualizando:/)).toHaveCount(0);
    const stoppedAt = await currentTime(page);
    expect(stoppedAt).toBeGreaterThanOrEqual(seconds(to) - 0.5);
    expect(stoppedAt).toBeLessThan(seconds(to) + 4);
  });

  test('la transcripción sigue al video y se puede tocar para ir a ese momento', async ({
    page,
  }) => {
    await openVideoProject(page);
    const transcript = page.locator('details', { hasText: 'Transcripción' });
    await expect(transcript.getByText(/aproximados/)).toBeVisible();

    await page.evaluate(() => {
      const video = document.querySelector('video');
      if (video) video.currentTime = 20;
    });
    await expect(transcript.locator('[aria-current="true"]')).toContainText(
      'Primero, graba en un cuarto',
    );

    await transcript.getByRole('button', { name: /Casi todos gastan en la cámara/ }).click();
    await expect.poll(() => currentTime(page)).toBeCloseTo(3.5, 0);
    await expect(transcript.locator('[aria-current="true"]')).toContainText('Casi todos gastan');
  });

  test('el video lleva los subtítulos de la transcripción como pista', async ({ page }) => {
    await openVideoProject(page);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const track = document.querySelector('video')?.textTracks[0];
          return track ? { kind: track.kind, cues: track.cues?.length ?? 0 } : null;
        }),
      )
      .toEqual({ kind: 'captions', cues: 8 });
  });

  test('la barra espaciadora reproduce y pausa el video', async ({ page }) => {
    await openVideoProject(page);
    const paused = () => page.evaluate(() => document.querySelector('video')?.paused ?? true);
    expect(await paused()).toBe(true);
    await page.locator('h1').click();
    await page.keyboard.press('Space');
    await expect.poll(paused).toBe(false);
    await page.keyboard.press('Space');
    await expect.poll(paused).toBe(true);
  });
});

test.describe('proyecto sin video', () => {
  test('explica que solo hay transcripción y la vista previa no rompe nada', async ({ page }) => {
    await openAnalyzedProject(page);
    await expect(page.getByText(/solo tiene transcripción, sin video/)).toBeVisible();
    await expect(page.locator('video')).toHaveCount(0);

    const idea = cards(page).first();
    await idea.getByRole('button', { name: /^Previsualizar:/ }).click();
    await expect(idea.getByRole('button', { name: /./ }).first()).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // La transcripción sigue visible y marca el tramo de la idea elegida.
    await expect(page.locator('li[data-in-idea="true"]').first()).toBeVisible();
  });
});

test.describe('idioma', () => {
  test('la pantalla de ideas está completa en inglés', async ({ page }) => {
    // El proyecto se crea en español y luego se cambia el idioma de la interfaz con la lista del encabezado.
    await openAnalyzedProject(page, 'English check');
    await page.getByRole('combobox', { name: 'Idioma', exact: true }).selectOption('en');

    await expect(page.getByRole('status').filter({ hasText: /ideas found in/ })).toBeVisible();
    await expect(page.getByText('Best idea', { exact: true })).toBeVisible();
    await expect(page.getByText('Why').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ask for more ideas' })).toBeVisible();
    await expect(page.getByLabel('Sort by')).toBeVisible();
    await expect(page.getByText('Opens with a strong statement').first()).toBeVisible();
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  });
});

test.describe('accesibilidad de la pantalla de ideas', () => {
  for (const theme of ['dark', 'light'] as const) {
    for (const [name, viewport] of [
      ['escritorio', { width: 1440, height: 900 }],
      ['móvil', { width: 375, height: 812 }],
    ] as const) {
      test(`lista y cuadrícula, tema ${theme}, ${name}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.addInitScript((value) => localStorage.setItem('tijo.theme', value), theme);
        await openAnalyzedProject(page);
        await page.evaluate(() => document.fonts.ready);

        // Con una idea activa, una favorita y un descarte, para revisar todos los estados visuales.
        await cardByTitle(page, TITLE_SCRIPT)
          .getByRole('heading', { level: 3 })
          .getByRole('button')
          .click();
        await cardByTitle(page, TITLE_SCRIPT)
          .getByRole('button', { name: /^Favorita:/ })
          .click();
        await cardByTitle(page, TITLE_QUESTION)
          .getByRole('button', { name: /^Para exportar:/ })
          .click();
        await expectNoAxeViolations(page);

        await page.getByRole('button', { name: 'Cuadrícula' }).click();
        await expectNoAxeViolations(page);

        await page.getByLabel('Mostrar').selectOption('all');
        await expectNoAxeViolations(page);
      });
    }
  }

  test('los diálogos de atajos, importación y renombrar cumplen', async ({ page }) => {
    await openAnalyzedProject(page);

    await page.getByRole('button', { name: 'Atajos de teclado' }).click();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Cambiar transcripción' }).click();
    await expectNoAxeViolations(page);
    await page.getByLabel('Texto de la transcripción').fill('texto sin tiempos');
    await page.getByRole('button', { name: 'Importar y buscar ideas' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');

    await cards(page)
      .first()
      .getByRole('button', { name: /^Renombrar:/ })
      .click();
    await expectNoAxeViolations(page);
  });

  test('el estado vacío y el de "sin ideas" cumplen', async ({ page }) => {
    await createFromTranscript(
      page,
      'Muy corto',
      '1\n00:00:01,000 --> 00:00:03,500\nHola a todos.\n\n2\n00:00:04,000 --> 00:00:06,000\nBienvenidos.\n',
    );
    await expect(
      page.getByRole('heading', { name: 'No encontramos ideas con estos ajustes' }),
    ).toBeVisible();
    await expectNoAxeViolations(page);
  });
});
