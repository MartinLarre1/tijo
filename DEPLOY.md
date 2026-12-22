# Desplegar Tijo en Netlify (plan gratis), desde Windows

Todo lo de Tijo está pensado para el plan **Free** de Netlify. Lee primero la sección de créditos: es lo único que puede "romper" el costo cero.

## Antes de empezar: cómo funciona el plan gratis hoy

Datos de la documentación oficial de Netlify, verificados el 2026-12-20:

- El plan Free (de créditos) da **300 créditos al mes, fijos**. No se pueden comprar créditos extra ni añadir miembros.
- Si se agotan, **todos tus sitios de la cuenta se pausan** ("Site not available") hasta el siguiente ciclo. **No se cobra nada**, pero la app se cae.
- Lo que gasta créditos: **cada deploy a producción = 15 créditos** (unos 20 al mes como tope), **20 créditos por GB** de ancho de banda, 2 créditos por cada 10.000 peticiones y 10 créditos por GB-hora de funciones. Los deploy previews y los de rama cuestan 0.
- Si tu cuenta de Netlify es anterior al 4 de septiembre de 2025, puede estar en un plan anterior con otras reglas. Míralo en *Usage & billing*.

Qué significa para Tijo:

1. **Despliega a producción a mano y en hitos**, no con cada `git push`. Con 15 créditos por deploy, 20 deploys te consumen todo el mes.
2. Las fases con archivos pesados (Whisper local y ffmpeg.wasm, fases 4 y 8) harán que cada persona nueva descargue decenas de MB. A 20 créditos/GB, unos 15 GB de tráfico agotan el mes. Esto se revisará contigo antes de la Fase 8.

## Opción A: desde la terminal (recomendada para controlar créditos)

1. Crea tu cuenta gratis en https://app.netlify.com/signup (sin tarjeta).
2. Instala el CLI (una sola vez): `npm i -g netlify-cli`
3. Desde la carpeta `app/`:

   ```powershell
   cd app
   npm install
   npm run check          # debe pasar en verde antes de publicar
   netlify login          # lo ejecutas tú: abre el navegador para autorizar
   netlify init           # crea el sitio; elige "Create & configure a new project"
   netlify deploy --prod --dir=dist
   ```

   `npm run check` ya construye `dist/`. Para publicar un borrador de prueba (no gasta créditos de producción) usa `netlify deploy --dir=dist` sin `--prod`.
4. El comando termina con la URL del sitio.

Yo (Claude) no inicio sesión por ti ni guardo tokens: `netlify login` lo ejecutas tú.

## Opción B: conectar un repositorio de GitHub

1. Sube este repositorio a GitHub (la raíz del proyecto, no solo `app/`).
2. En Netlify: *Add new project → Import an existing project → GitHub* y elige el repositorio.
3. Pon **Base directory = `app`**. El resto (comando `npm run build`, carpeta `dist`, funciones) lo lee de `app/netlify.toml`.
4. **Evita gastar créditos sin querer:** cada push a la rama de producción se publica solo y cuesta 15 créditos. Netlify permite bloquear un deploy y detener la publicación automática de la rama de producción (*Deploys → Stop auto publishing*); así puedes seguir subiendo código y publicar cuando tú decidas.

## Variables de entorno

Ninguna es obligatoria. Las opcionales están en `app/.env.example` (URL del sitio, enlaces de redes, enlace para reportar problemas). En Netlify se ponen en *Site configuration → Environment variables*; con la Opción A también sirve un archivo `app/.env.local` al construir en tu equipo.

Nunca pongas claves de API en variables de entorno de Tijo: cada persona escribe la suya en su navegador y no pasa por tu sitio.

## Cambiar el nombre del sitio a `tijo`

*Site configuration → General → Change site name* y escribe `tijo` (queda `tijo.netlify.app`). Si ya está ocupado, prueba `tijo-app` y cambia la URL en `app/.env.local` (`VITE_SITE_URL=https://tijo-app.netlify.app`) o déjala: en Netlify el build usa su propia variable `URL`. **Comprueba antes que el nombre y el usuario de tus redes estén libres.**

## Después de publicar

1. Abre la URL en Chrome y en el móvil.
2. En `/ayuda/diagnostico` comprueba que todo se detecta bien (en especial *Aislamiento entre orígenes*: con él, la transcripción usa varios hilos). Luego prueba una transcripción con un video corto.
3. Comparte la URL y mira *Usage & billing* de vez en cuando para ver cuántos créditos llevas.

## Si algo falla

- El build dice que falta Node: Netlify lee `app/.nvmrc` (Node 24).
- Las rutas como `/planes` dan 404 al recargar: la redirección SPA está en `app/netlify.toml`; confirma que *Base directory* es `app`.
- Un recurso no carga y la consola menciona "Content Security Policy": la CSP vive en `app/public/_headers`; admite Hugging Face (modelos de Whisper) y las cuatro APIs de IA. Si agregas un proveedor, suma su dominio ahí.
- **El despliegue rechaza un archivo por pesado (Fase 4):** el `.wasm` de ONNX Runtime (`dist/assets/ort-wasm-simd-threaded.asyncify-*.wasm`) pesa **27 MB** (6,8 MB comprimido). Netlify no documenta un tope por archivo y su personal solo *recomienda* no pasar de 10 MB, así que **no pude comprobar que lo acepte** sin desplegar. Si falla, escríbeme el mensaje exacto: el plan B es el build `jspi` (16,8 MB, solo Chrome 137+) o servir ese archivo desde otro sitio gratuito.
- **La transcripción no arranca en producción:** abre `/ayuda/diagnostico` y confirma que *Aislamiento entre orígenes* y *SharedArrayBuffer* dicen "Sí". Si dicen "No", las cabeceras `Cross-Origin-Opener-Policy` y `Cross-Origin-Embedder-Policy` de `app/public/_headers` no se están aplicando.
