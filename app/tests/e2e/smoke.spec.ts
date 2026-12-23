import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const FIREFOX_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';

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

/** Recoge errores de consola y de página (incluye violaciones de CSP, que Chrome reporta como errores). */
function collectProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console.error: ${message.text()}`);
  });
  return problems;
}

test.describe('landing y navegación', () => {
  test('la landing carga sin errores, con las cabeceras de seguridad y sin pedir nada externo', async ({
    page,
    baseURL,
  }) => {
    const problems = collectProblems(page);
    const external: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.origin !== new URL(baseURL ?? '').origin && url.protocol.startsWith('http')) {
        external.push(request.url());
      }
    });

    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    const headers = response?.headers() ?? {};
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');

    await expect(page).toHaveTitle('Tijo: creemos juntos');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Creemos juntos.');
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');

    expect(external, 'peticiones a otros dominios (CDN, analítica...)').toEqual([]);
    expect(problems, 'errores de consola o de CSP').toEqual([]);
    expect(await page.context().cookies(), 'cookies').toEqual([]);
  });

  test('las fuentes de la marca se cargan desde el propio sitio', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const loaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return {
        dmSans: document.fonts.check('16px "DM Sans"'),
        fascinate: document.fonts.check('48px Fascinate'),
        mono: document.fonts.check('13px "JetBrains Mono"'),
      };
    });
    expect(loaded).toEqual({ dmSans: true, fascinate: true, mono: true });
  });

  test('"Probar Tijo" lleva a /app y el menú principal lleva a la ayuda', async ({ page }) => {
    await page.goto('/');
    const header = page.locator('header');

    await header.getByRole('link', { name: 'Probar Tijo' }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tus proyectos');

    await header.getByRole('link', { name: 'Ayuda' }).click();
    await expect(page).toHaveURL(/\/ayuda$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ayuda');

    // La página actual queda marcada para lectores de pantalla.
    await expect(header.getByRole('link', { name: 'Ayuda' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('el diagnóstico muestra el estado real del navegador', async ({ page }) => {
    await page.goto('/ayuda/diagnostico');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Diagnóstico');
    await expect(page.getByText('WebGPU', { exact: true })).toBeVisible();
    await expect(page.getByText('SharedArrayBuffer', { exact: true })).toBeVisible();
    await expect(page.getByText('Prueba de ffmpeg.wasm')).toBeVisible();
    // Desde la Fase 4 el sitio manda COOP + COEP: la página está aislada y puede usar varios hilos.
    const row = page.getByRole('listitem').filter({ hasText: 'Aislamiento entre orígenes' });
    await expect(row).toContainText('Sí');
    await expect(page.getByRole('listitem').filter({ hasText: 'SharedArrayBuffer' })).toContainText(
      'Sí',
    );
    // Y estas filas dicen cómo correrá la transcripción local en ESTE navegador.
    await expect(page.getByText('Decodificar audio AAC', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('listitem').filter({ hasText: 'Transcripción local' }),
    ).toContainText(/CPU, hasta \d+ hilos/);
    await expect(
      page.getByRole('listitem').filter({ hasText: 'Modelos de Whisper guardados' }),
    ).toContainText('Ninguno todavía');
    await expect(page.getByRole('button', { name: 'Copiar detalles técnicos' })).toBeVisible();
  });

  test('una ruta que no existe muestra la 404 de la marca', async ({ page }) => {
    await page.goto('/esto-no-existe');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('No encontramos esa página');
    await page.getByRole('link', { name: 'Volver al inicio' }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('enlazar directo a una subruta funciona (redirección SPA)', async ({ page }) => {
    const response = await page.goto('/ayuda/diagnostico');
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Diagnóstico');
  });

  test('"Cómo funciona" lleva a la sección, también desde otra página', async ({ page }) => {
    await page.goto('/ayuda');
    await page.locator('header').getByRole('link', { name: 'Cómo funciona' }).click();
    await expect(page).toHaveURL(/\/#como-funciona$/);
    const section = page.locator('#como-funciona');
    await expect(section).toBeInViewport();
  });

  test('las preguntas frecuentes se abren con el teclado', async ({ page }) => {
    await page.goto('/');
    // El elemento enfocable es el <summary>, no el texto que lleva dentro.
    const summary = page.locator('summary', { hasText: '¿Qué formatos acepta?' });
    await summary.focus();
    await expect(summary).toBeFocused();
    const details = page.locator('details').first();
    await expect(details).not.toHaveAttribute('open', '');
    await page.keyboard.press('Enter');
    await expect(details).toHaveAttribute('open', '');
    await expect(page.getByText('Videos MP4, MOV, MKV y WEBM')).toBeVisible();
  });
});

test.describe('tema e idioma', () => {
  test('abre en oscuro, cambia a claro, y lo recuerda al recargar', async ({ page }) => {
    await page.goto('/');
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark');

    await page.getByRole('button', { name: 'Cambiar a tema claro' }).click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('button', { name: 'Cambiar a tema oscuro' })).toBeVisible();
  });

  test('theme-init.js aplica el tema guardado antes de que cargue la app (sin parpadeo)', async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.setItem('tijo.theme', 'light'));

    // Se retiene el bundle de la app: mientras no llegue, solo puede haber puesto el tema el script
    // externo del <head> (theme-init.js). Es determinista, a diferencia de "correr" contra React.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/assets/index-*.js', async (route) => {
      await held;
      await route.continue();
    });

    await page.goto('/', { waitUntil: 'commit' });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
      .toBe('light');
    expect(await page.evaluate(() => document.getElementById('root')?.childElementCount ?? 0)).toBe(
      0,
    );

    release();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('"system" sigue al sistema operativo', async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: 'light' });
    const page = await context.newPage();
    await page.addInitScript(() => localStorage.setItem('tijo.theme', 'system'));
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await context.close();
  });

  test('un valor basura guardado en el almacenamiento cae al tema oscuro', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('tijo.theme', 'fucsia'));
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('el idioma cambia a inglés, actualiza <html lang> y persiste', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('combobox', { name: 'Idioma', exact: true }).selectOption('en');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText("Let's create together.");
    await expect(page).toHaveTitle("Tijo: let's create together");

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText("Let's create together.");
    await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('es');
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  });

  for (const [locale, label, title] of [
    ['fr', 'Langue', 'Créons ensemble.'],
    ['pt', 'Idioma', 'Vamos criar juntos.'],
  ] as const) {
    test(`el idioma cambia a ${locale} y persiste`, async ({ page }) => {
      await page.goto('/');
      await page.getByRole('combobox', { name: 'Idioma', exact: true }).selectOption(locale);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
      await expect(page.getByRole('combobox', { name: label, exact: true })).toBeVisible();
    });
  }
});

test.describe('accesibilidad por teclado', () => {
  test('el primer Tab llega al enlace "Saltar al contenido" y lo lleva al contenido', async ({
    page,
  }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Saltar al contenido' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page.locator('main')).toBeFocused();
  });

  test('todo elemento enfocable muestra el anillo de foco dorado', async ({ page }) => {
    await page.goto('/');
    const gold = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--gold)';
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });

    for (let step = 0; step < 14; step += 1) {
      await page.keyboard.press('Tab');
      const ring = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        return {
          name: `${el.tagName.toLowerCase()} ${(el.textContent ?? '').trim().slice(0, 30)}`,
          width: style.outlineWidth,
          style: style.outlineStyle,
          color: style.outlineColor,
        };
      });
      expect(ring, `Tab ${step + 1}`).not.toBeNull();
      expect(ring?.style, ring?.name).toBe('solid');
      expect(ring?.width, ring?.name).toBe('2px');
      expect(ring?.color, ring?.name).toBe(gold);
    }
  });

  test('con "reducir movimiento" no hay animaciones ni desplazamiento suave', async ({
    browser,
  }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto('/');
    const motion = await page.evaluate(() => ({
      scroll: getComputedStyle(document.documentElement).scrollBehavior,
      transition: getComputedStyle(document.querySelector('.btn') as Element).transitionDuration,
    }));
    expect(motion.scroll).toBe('auto');
    expect(parseFloat(motion.transition.split(',')[0] ?? '1')).toBeLessThan(0.001);
    await context.close();
  });
});

test.describe('encabezado según el ancho de pantalla', () => {
  test('en escritorio: navegación y botón principal visibles, sin hamburguesa', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const header = page.locator('header');
    await expect(header.getByRole('link', { name: 'Ayuda' })).toBeVisible();
    await expect(header.getByRole('link', { name: 'Probar Tijo' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Abrir menú' })).toBeHidden();
  });

  test('justo bajo el punto de corte (859 px): hamburguesa y sin botón principal en la barra', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 859, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Abrir menú' })).toBeVisible();
    await expect(page.locator('header').getByRole('link', { name: 'Probar Tijo' })).toBeHidden();
    await page.setViewportSize({ width: 860, height: 900 });
    await expect(page.getByRole('button', { name: 'Abrir menú' })).toBeHidden();
    await expect(page.locator('header').getByRole('link', { name: 'Probar Tijo' })).toBeVisible();
  });
});

test.describe('aviso de navegador', () => {
  test.describe('Firefox (funciones limitadas)', () => {
    test.use({ userAgent: FIREFOX_UA });

    for (const path of ['/app', '/ayuda/diagnostico']) {
      test(`${path} avisa, sin bloquear, y cumple accesibilidad`, async ({ page }) => {
        await page.goto(path);
        const notice = page.getByRole('region', { name: 'Tu navegador tiene funciones limitadas' });
        await expect(notice).toBeVisible();
        await expect(notice).toContainText('Estás usando Firefox');
        await expect(notice.getByRole('link', { name: 'Ver el diagnóstico' })).toHaveAttribute(
          'href',
          '/ayuda/diagnostico',
        );
        // No es un error: no usa role="alert".
        await expect(page.getByRole('alert')).toHaveCount(0);
        await expectNoAxeViolations(page);
      });
    }

    test('el aviso no es un encabezado: el orden de títulos sigue empezando por el <h1>', async ({
      page,
    }) => {
      await page.goto('/app');
      // La página se carga bajo demanda: se espera a que estén el título y el aviso antes de medir.
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const notice = page.getByRole('region', { name: 'Tu navegador tiene funciones limitadas' });
      await expect(notice).toBeVisible();
      await expect(notice.getByRole('heading')).toHaveCount(0);
      const levels = await page.evaluate(() =>
        [...document.querySelectorAll('main h1, main h2')].map((h) => h.tagName),
      );
      expect(levels[0]).toBe('H1');
    });
  });

  test.describe('navegador sin una función esencial', () => {
    test('avisa con rol "alert", dice qué falta y cumple accesibilidad', async ({ page }) => {
      // Simula un navegador sin WebAssembly.
      await page.addInitScript(() => {
        Object.defineProperty(window, 'WebAssembly', { value: undefined, configurable: true });
      });
      await page.goto('/app');
      const alert = page.getByRole('alert');
      await expect(alert).toContainText('Tu navegador no es compatible');
      await expect(alert).toContainText('WebAssembly');
      await expectNoAxeViolations(page);
    });
  });

  test('en inglés, un navegador desconocido no deja texto en español', async ({ browser }) => {
    const context = await browser.newContext({ userAgent: 'curl/8.0' });
    const page = await context.newPage();
    await page.addInitScript(() => localStorage.setItem('tijo.locale', 'en'));
    await page.goto('/app');
    const notice = page.getByRole('region', { name: 'Your browser has limited features' });
    await expect(notice).toContainText('You are using unknown browser');
    await expect(notice).not.toContainText('desconocido');
    await context.close();
  });
});

test.describe('pantalla de error', () => {
  test('si falla la descarga de una página (despliegue nuevo), se muestra el error y se puede copiar el detalle', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.route('**/assets/Help-*.js', (route) => route.abort());
    await page.goto('/');
    await page.locator('header').getByRole('link', { name: 'Ayuda' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Algo salió mal' })).toBeVisible();
    // El encabezado y el pie siguen ahí: el error no tumba toda la aplicación.
    await expect(page.locator('header')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
    await expectNoAxeViolations(page);

    await page.getByRole('button', { name: 'Copiar detalles técnicos' }).click();
    await expect(page.getByText('Copiado')).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain('Tijo 0.1.0');
    expect(copied).toContain('Ruta: /ayuda');
    // No lleva datos de la persona: ni video, ni transcripción, ni claves.
    expect(copied).not.toMatch(/api[_-]?key|sk-|transcrip/i);
  });
});

test.describe('menú en móvil', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test('los enlaces del menú ocupan todo el ancho (líneas separadoras completas)', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir menú' }).click();
    const link = page
      .getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Ayuda' });
    const box = await link.boundingBox();
    // 375 px de pantalla menos 2 × 20 px de margen = 335 px.
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(330);
  });

  test('se abre, se cierra con Escape devolviendo el foco y se cierra al navegar', async ({
    page,
  }) => {
    await page.goto('/');
    const toggle = page.getByRole('button', { name: 'Abrir menú' });
    const nav = page.getByRole('navigation', { name: 'Navegación principal' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(nav.getByRole('link', { name: 'Ayuda' })).toBeHidden();

    await toggle.click();
    await expect(page.getByRole('button', { name: 'Cerrar menú' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(nav.getByRole('link', { name: 'Ayuda' })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(nav.getByRole('link', { name: 'Ayuda' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Abrir menú' })).toBeFocused();

    await page.getByRole('button', { name: 'Abrir menú' }).click();
    await nav.getByRole('link', { name: 'Ayuda' }).click();
    await expect(page).toHaveURL(/\/ayuda$/);
    await expect(page.getByRole('button', { name: 'Abrir menú' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Ayuda' })).toBeHidden();
  });

  test('no hay desbordamiento horizontal en ninguna página', async ({ page }) => {
    for (const path of ['/', '/ayuda', '/ayuda/diagnostico', '/app', '/nada']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `desbordamiento en ${path}`).toBeLessThanOrEqual(0);
    }
  });
});

test.describe('SEO y recursos estáticos', () => {
  test('metadatos sociales y recursos que existen', async ({ page, request }) => {
    await page.goto('/');
    // Con VITE_SITE_URL llevan la URL absoluta; sin ella no están (nunca una relativa ni una inventada).
    for (const property of ['og:image', 'og:url']) {
      const meta = page.locator(`meta[property="${property}"]`);
      if (await meta.count()) expect(await meta.getAttribute('content')).toMatch(/^https:\/\//);
    }
    expect(await page.content()).not.toContain('__SITE_URL__');
    expect(await page.locator('html').getAttribute('lang')).toBe('es');

    for (const path of [
      '/favicon.ico',
      '/favicon.svg',
      '/favicon-32.png',
      '/apple-touch-icon.png',
      '/icon-192.png',
      '/icon-512.png',
      '/og-image.png',
      '/robots.txt',
      '/brand/tijo-logo-dark.svg',
      '/brand/tijo-logo-light.svg',
    ]) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(200);
    }

    const manifest = (await (await request.get('/manifest.webmanifest')).json()) as {
      name: string;
      icons: { src: string }[];
    };
    expect(manifest.name).toBe('Tijo');
    for (const icon of manifest.icons) {
      expect((await request.get(icon.src)).status(), icon.src).toBe(200);
    }
  });

  test('los archivos con hash tienen caché inmutable y el HTML no', async ({ page, request }) => {
    await page.goto('/');
    const asset = await page.locator('script[type="module"]').first().getAttribute('src');
    expect(asset).toMatch(/^\/assets\//);
    const res = await request.get(asset ?? '');
    expect(res.headers()['cache-control']).toContain('immutable');
    const html = await request.get('/');
    expect(html.headers()['cache-control'] ?? '').not.toContain('immutable');
  });
});
