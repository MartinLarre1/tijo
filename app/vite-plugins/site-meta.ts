// Fija la URL pública del sitio en el HTML y genera `sitemap.xml` y `robots.txt` con URL absoluta.
//
// La URL sale de VITE_SITE_URL. Sin ella no se inventa ninguna: el subdominio `*.workers.dev` depende de la cuenta y no
// se conoce hasta publicar por primera vez. En ese caso se omite lo que exige una URL absoluta.

import type { Plugin } from 'vite';

/** Rutas públicas que van al sitemap. `/app/*` es la herramienta y no se indexa. */
export const SITEMAP_PATHS = ['/', '/planes', '/ayuda'] as const;

/** La URL sin barra final, o '' si no se definió. */
export function resolveSiteUrl(raw: string | undefined): string {
  const url = (raw ?? '').trim().replace(/\/+$/, '');
  if (url && !/^https?:\/\/[^/]+/.test(url))
    throw new Error(`VITE_SITE_URL tiene que empezar con https://, y es "${url}"`);
  return url;
}

export function buildSitemap(siteUrl: string): string {
  const urls = SITEMAP_PATHS.map(
    (path) => `  <url><loc>${siteUrl}${path === '/' ? '/' : path}</loc></url>`,
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function buildRobots(siteUrl: string): string {
  const rules = 'User-agent: *\nAllow: /\nDisallow: /app/\n';
  return siteUrl ? `${rules}\nSitemap: ${siteUrl}/sitemap.xml\n` : rules;
}

/** Recibe la URL ya resuelta (ver `resolveSiteUrl`): el plugin no lee el entorno por su cuenta. */
export function siteMeta(siteUrl: string): Plugin {
  return {
    name: 'tijo:site-meta',
    transformIndexHtml(html) {
      // Sin URL se quitan esas etiquetas: Open Graph no admite direcciones relativas.
      return siteUrl
        ? html.replaceAll('__SITE_URL__', siteUrl)
        : html.replace(/\s*<meta[^>]*__SITE_URL__[^>]*>/g, '');
    },
    generateBundle() {
      if (siteUrl)
        this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: buildSitemap(siteUrl) });
      else
        this.warn(
          'falta VITE_SITE_URL: sin sitemap ni imagen al compartir enlaces (ver DEPLOY.md)',
        );
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: buildRobots(siteUrl) });
    },
  };
}
