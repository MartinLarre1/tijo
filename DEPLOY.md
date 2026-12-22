# Publicar Tijo en Cloudflare (gratis), desde Windows

Tijo es solo archivos estáticos: no tiene servidor propio. Se publica en **Cloudflare Workers** con un comando, sin tarjeta y sin comprar un dominio. Límites y comandos verificados en la documentación oficial el 2026-12-22.

## La primera vez

1. Crea tu cuenta gratis en https://dash.cloudflare.com/sign-up. No hace falta elegir un plan de pago ni agregar un dominio.
2. Abre PowerShell en la carpeta del proyecto:

   ```powershell
   cd app
   npm install
   npx cf auth login      # abre el navegador para autorizar; lo haces tú
   npx cf auth whoami     # confirma con qué cuenta entraste
   npm run deploy
   ```

   `npm run deploy` corre todas las comprobaciones (`npm run check`), construye `dist/` y lo publica. Si algo falla, no publica nada.
   Si tu cuenta es nueva, puede preguntarte si quieres registrar un subdominio de `workers.dev`: di que sí y elige un nombre. Es público, va en la dirección del sitio.
3. Al terminar, la CLI muestra la dirección: `https://tijo.<tu-subdominio>.workers.dev`. El subdominio es de tu cuenta; se ve y se cambia en el panel, en **Workers & Pages → Your subdomain → Change**.
4. Con esa dirección, crea el archivo `app/.env.local` con esta línea (usa la tuya) y publica otra vez:

   ```
   VITE_SITE_URL=https://tijo.<tu-subdominio>.workers.dev
   ```

   Sirve para el sitemap y para la imagen que se ve al compartir el enlace. Sin eso todo lo demás funciona igual, y el build te lo recuerda con un aviso.

## Las siguientes veces

```powershell
cd app
npm run deploy
```

## Probar sin publicar

```powershell
npm run deploy:dry           # construye y revisa todo lo que se subiría; no necesita cuenta
npm run build
npm run preview:cloudflare   # abre http://localhost:8787 con el mismo motor que usa Cloudflare
```

## Volver a una versión anterior

En el panel: **Workers & Pages → tijo → Deployments → ⋯** junto a la versión que quieras **→ Rollback**. Se puede volver a cualquiera de las 100 más recientes. Para ver la lista desde la terminal: `npx cf workers versions list --worker tijo`.

La alternativa es publicar otra vez un commit anterior, siempre que sea posterior al cambio a Cloudflare (los de antes no tienen esta configuración): `git switch --detach <commit>`, `npm install`, `npm run deploy` y `git switch main`.

## Qué incluye el plan gratis

| Límite | Valor | Tijo |
|---|---|---|
| Peticiones a archivos estáticos | Gratis e ilimitadas | Todo Tijo es esto |
| Peticiones que ejecutan código | 100.000 por día | No usa ninguna |
| Tamaño de cada archivo | 25 MiB | El mayor pesa 20 MiB |
| Archivos por versión | 20.000 | Unos 90 |

- **Si un archivo se pasa, falla el build**, antes de publicar. Los motores de Whisper (25,6 MiB) y de ffmpeg (unos 32 MiB) se pasan: el build los parte y el navegador los une (`app/vite-plugins/split-files.ts`).
- Cloudflare recomienda `workers.dev` para proyectos personales, y un dominio propio para lo que sea crítico. Tijo no necesita dominio para funcionar.

## Variables de entorno

Ninguna es obligatoria. Las opcionales están en `app/.env.example` y se ponen en `app/.env.local`. Se leen al construir: si cambias una, vuelve a publicar.

**No pongas claves ni tokens ahí.** Las claves de IA las escribe cada persona en su navegador. `npx cf auth login` guarda tu sesión fuera del proyecto.

## Privacidad de la CLI

`cf` envía estadísticas de uso anónimas a Cloudflare, y al publicar, la lista de dependencias de npm. No afecta a quienes usan Tijo. Para apagarlo:

```powershell
npx cf cli telemetry disable
$env:CLOUDFLARE_DEPENDENCIES_INSTRUMENTATION="false"   # en la terminal desde la que publicas
```

## Después de publicar

1. Abre la dirección en Chrome y en el móvil. Entra a `/planes` y recarga: tiene que cargar igual.
2. En `/ayuda/diagnostico`, *Aislamiento entre orígenes* y *SharedArrayBuffer* tienen que decir "Sí".
   En la misma página, pulsa **Probar** en *Prueba de ffmpeg.wasm*: tiene que decir "Funciona (varios hilos…)".
3. Transcribe un video corto (30 a 60 segundos) y crea **un** clip MP4.

## Si algo falla

- **PowerShell dice que la ejecución de scripts está deshabilitada:** escribe `npm.cmd` y `npx.cmd` en vez de `npm` y `npx`.
- **Pide iniciar sesión otra vez:** `npx cf auth login`.
- **La página se ve rota justo después de publicar:** los cambios tardan unos segundos en llegar a todos lados. Espera y recarga con Ctrl+F5.
- **La transcripción no arranca:** mira el paso 2 de arriba. Si dice "No", no se están aplicando las cabeceras de `app/public/_headers`.
- **La consola menciona "Content Security Policy":** la lista de sitios permitidos está en `app/public/_headers`. Admite Hugging Face (modelos de Whisper) y las cuatro APIs de IA.
- **`[tijo:hosting-limits] no se podría publicar`:** un archivo pasa de 25 MiB. El mensaje dice cuál; hay que importarlo con `?chunks`.
