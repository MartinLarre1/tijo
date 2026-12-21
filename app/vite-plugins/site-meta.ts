// Fija la URL pública del sitio en el HTML y genera `sitemap.xml` y `robots.txt` con URL absoluta.
//
// Prioridad de la URL: VITE_SITE_URL (la pones tú) > URL (la define Netlify en el build) > por defecto.

import type { Plugin } from 'vite';

export const DEFAULT_SITE_URL = 'https://tijo.netlify.app';

/** Rutas públicas que van al sitemap. `/app/*` es la herramienta y no se indexa. */
export const SITEMAP_PATHS = ['/', '/planes', '/ayuda'] as const;

export function resolveSiteUrl(env: Record<string, string | undefined>): string {
  const raw = env.VITE_SITE_URL || env.URL || DEFAULT_SITE_URL;
  return raw.replace(/\/+$/, '');
}

export function buildSitemap(siteUrl: string): string {
  const urls = SITEMAP_PATHS.map(
    (path) => `  <url><loc>${siteUrl}${path === '/' ? '/' : path}</loc></url>`,
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function buildRobots(siteUrl: string): string {
  return `User-agent: *\nAllow: /\nDisallow: /app/\n\nSitemap: ${siteUrl}/sitemap.xml\n`;
}

/** Recibe la URL ya resuelta (ver `resolveSiteUrl`): el plugin no lee el entorno por su cuenta. */
export function siteMeta(siteUrl: string): Plugin {
  return {
    name: 'tijo:site-meta',
    transformIndexHtml(html) {
      return html.replaceAll('__SITE_URL__', siteUrl);
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: buildSitemap(siteUrl) });
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: buildRobots(siteUrl) });
    },
  };
}
