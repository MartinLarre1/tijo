import { expect, test } from '@playwright/test';

test('la app no provoca avisos de la política de seguridad (CSP)', async ({ page }) => {
  const violations: string[] = [];
  await page.exposeFunction('onViolation', (text: string) => violations.push(text));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      void (window as unknown as { onViolation: (text: string) => void }).onViolation(
        `${event.violatedDirective} ${event.sourceFile}`,
      );
    });
  });
  for (const route of ['/', '/app', '/app/nuevo', '/app/ajustes', '/ayuda/diagnostico']) {
    await page.goto(route);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
  }
  expect(violations).toEqual([]);
});

test('al entrar directo a una página se ve el marco mientras baja su código', async ({ page }) => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/assets/Settings-*.js', async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto('/app/ajustes', { waitUntil: 'commit' });
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByText('Cargando…')).toBeVisible();
  release();
  await expect(page.getByRole('heading', { level: 1, name: 'Ajustes' })).toBeVisible();
  await expect(page.getByText('Cargando…')).toBeHidden();
});

test('una dirección nueva en la misma pestaña abre arriba; al recargar se conserva el lugar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 600 });
  await page.goto('/ayuda');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 500));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(500);
  await page.reload();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(500);
  await page.goto('/app/ajustes');
  await expect(page.getByRole('heading', { level: 1, name: 'Ajustes' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('en un celular angosto entran las tres pestañas de la app', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/app');
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Ajustes' })).toBeInViewport({
    ratio: 1,
  });
});
