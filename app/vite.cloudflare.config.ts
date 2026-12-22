// Solo para `npm run preview:cloudflare`: sirve en local, con el motor de Cloudflare (workerd), exactamente lo que
// `cf deploy ./dist --dry-run` dejó en `.cloudflare/output`. No se usa para construir ni para publicar.
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [cloudflare()],
  preview: { port: 8787, strictPort: true },
});
