import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Auditoría automática de accesibilidad (axe-core, WCAG 2.0/2.1 A y AA, incluye contraste de color)
// en todas las páginas, en los dos temas y en escritorio y móvil.
// Es una comprobación automática: no sustituye a una revisión manual con lector de pantalla.

const ROUTES = [
  '/',
  '/planes',
  '/ayuda',
  '/ayuda/diagnostico',
  '/app',
  '/app/nuevo',
  '/app/ajustes',
  '/no-existe',
];
const THEMES = ['dark', 'light'] as const;
const VIEWPORTS = {
  escritorio: { width: 1440, height: 900 },
  movil: { width: 375, height: 812 },
} as const;

for (const [viewportName, viewport] of Object.entries(VIEWPORTS)) {
  for (const theme of THEMES) {
    test.describe(`axe: ${viewportName}, tema ${theme}`, () => {
      test.use({ viewport });

      for (const route of ROUTES) {
        test(`${route} no tiene violaciones WCAG AA`, async ({ page }) => {
          await page.addInitScript((value) => localStorage.setItem('tijo.theme', value), theme);
          await page.goto(route);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await page.waitForLoadState('networkidle');
          await page.evaluate(() => document.fonts.ready);

          // Se abren todas las respuestas para que axe también revise su contraste.
          await page.evaluate(() => {
            document.querySelectorAll('details').forEach((d) => (d.open = true));
          });

          const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
            .analyze();

          const summary = results.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            help: v.help,
            nodes: v.nodes
              .slice(0, 3)
              .map((n) => ({ target: n.target, html: n.html.slice(0, 120) })),
          }));
          expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
        });
      }
    });
  }
}
