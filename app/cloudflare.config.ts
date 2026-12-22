// Tijo en Cloudflare: solo archivos estáticos, sin código en el servidor (no hay `entrypoint`), así que todas las
// peticiones son gratis e ilimitadas. Las cabeceras están en `public/_headers`. Cómo publicar: ../DEPLOY.md
import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    // La dirección queda https://<name>.<tu-subdominio>.workers.dev
    name: 'tijo',
    workersDev: true,
    compatibilityDate: '2026-12-22',
    // Cualquier ruta que no sea un archivo carga index.html y la resuelve React Router.
    assets: { notFoundHandling: 'single-page-application' },
  },
});
