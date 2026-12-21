import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SITE_URL,
  buildRobots,
  buildSitemap,
  resolveSiteUrl,
  siteMeta,
} from '../../vite-plugins/site-meta';

describe('siteMeta (plugin de Vite)', () => {
  it('sustituye __SITE_URL__ en el HTML por la URL que recibe', () => {
    const transform = siteMeta('https://mio.test').transformIndexHtml as unknown as (
      html: string,
    ) => string;
    expect(transform('<meta content="__SITE_URL__/og.png"><a href="__SITE_URL__/">')).toBe(
      '<meta content="https://mio.test/og.png"><a href="https://mio.test/">',
    );
  });
});

describe('resolveSiteUrl', () => {
  it('prioridad: VITE_SITE_URL, luego URL de Netlify, luego el valor por defecto', () => {
    expect(resolveSiteUrl({ VITE_SITE_URL: 'https://mio.test', URL: 'https://netlify.test' })).toBe(
      'https://mio.test',
    );
    expect(resolveSiteUrl({ URL: 'https://netlify.test' })).toBe('https://netlify.test');
    expect(resolveSiteUrl({})).toBe(DEFAULT_SITE_URL);
  });

  it('quita las barras finales para no generar URLs con //', () => {
    expect(resolveSiteUrl({ URL: 'https://netlify.test///' })).toBe('https://netlify.test');
  });
});

describe('sitemap.xml y robots.txt', () => {
  const site = 'https://tijo.test';

  it('el sitemap lista solo páginas públicas, con URL absoluta', () => {
    const xml = buildSitemap(site);
    expect(xml).toContain('<loc>https://tijo.test/</loc>');
    expect(xml).toContain('<loc>https://tijo.test/planes</loc>');
    expect(xml).toContain('<loc>https://tijo.test/ayuda</loc>');
    expect(xml).not.toContain('/app');
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });

  it('robots.txt permite el sitio, oculta /app/ y apunta al sitemap', () => {
    const robots = buildRobots(site);
    expect(robots).toContain('Disallow: /app/');
    expect(robots).toContain('Sitemap: https://tijo.test/sitemap.xml');
  });
});
