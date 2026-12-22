import { describe, expect, it } from 'vitest';
import { buildRobots, buildSitemap, resolveSiteUrl, siteMeta } from '../../vite-plugins/site-meta';

describe('siteMeta (plugin de Vite)', () => {
  it('sustituye __SITE_URL__ en el HTML por la URL que recibe', () => {
    const transform = siteMeta('https://mio.test').transformIndexHtml as unknown as (
      html: string,
    ) => string;
    expect(transform('<meta content="__SITE_URL__/og.png"><a href="__SITE_URL__/">')).toBe(
      '<meta content="https://mio.test/og.png"><a href="https://mio.test/">',
    );
  });

  it('sin URL quita las etiquetas que la necesitan y deja las demás', () => {
    const transform = siteMeta('').transformIndexHtml as unknown as (html: string) => string;
    expect(
      transform(
        '<meta name="a" content="b" />\n  <meta property="og:url" content="__SITE_URL__/" />\n  <title>x</title>',
      ),
    ).toBe('<meta name="a" content="b" />\n  <title>x</title>');
  });
});

describe('resolveSiteUrl', () => {
  it('sin VITE_SITE_URL no se inventa ninguna dirección', () => {
    expect(resolveSiteUrl(undefined)).toBe('');
    expect(resolveSiteUrl(' ')).toBe('');
  });

  it('avisa si no es una dirección completa', () => {
    expect(() => resolveSiteUrl('tijo.test')).toThrow(/https:\/\//);
  });

  it('quita las barras finales para no generar URLs con //', () => {
    expect(resolveSiteUrl('https://mio.test///')).toBe('https://mio.test');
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
    expect(buildRobots('')).not.toContain('Sitemap');
    expect(buildRobots('')).toContain('Disallow: /app/');
  });
});
