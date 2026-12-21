# Decisiones técnicas de Tijo

Una línea por decisión: qué elegí, por qué y qué descarté. Las verificaciones en documentación oficial llevan fecha.

## Fase 1 (2026-12-20)

### Herramientas y versiones (verificadas con `npm view` el 2026-12-20)

- **TypeScript `~6.0.3`**, no 7.1.2 (que es `latest`). Porque `typescript-eslint` 8.76 declara `typescript >=4.8.4 <6.1.0`; con TS 7 se rompe `npm run check`. Descartado: TS 7.
- **ESLint `9.39.x`**, no 10. Porque `eslint-plugin-jsx-a11y` (la regla de accesibilidad estática que queremos) solo admite hasta ESLint 9. Todo lo demás acepta 9. Descartado: ESLint 10 con `--legacy-peer-deps`.
- **React 19.3, Vite 8.4, `@vitejs/plugin-react` 6.3, Vitest 5.1, Prettier 3.10.** Son las versiones vigentes y compatibles entre sí (peers revisados). Vite 8 y Vitest 5 piden Node ≥ 22.12 / 24.
- **React Router 8.5 (paquete `react-router`)** en modo datos (`createBrowserRouter` + `RouterProvider` de `react-router/dom`), no modo framework (es una SPA). `react-router-dom@7` quedó como simple reexportación. Descartado: `react-router-dom` 7.
- **Node `24` en `app/.nvmrc`.** Coincide con el Node local del usuario (v24.19) y la documentación de Netlify advierte de problemas si la versión local y la de build difieren. Node 26 es hoy el LTS activo (v26.15.1, 2026-12-17) y se puede subir más adelante; Node 24 tiene soporte hasta abril de 2028. Netlify admite `.nvmrc`, `.node-version` o la variable `NODE_VERSION` (verificado en docs.netlify.com, 2026-12-20).
- **`package-lock.json` versionado**, para que Netlify instale exactamente lo probado.
- **Pruebas e2e con Chrome ya instalado** (`channel: 'chrome'` de Playwright). Evita descargar un Chromium aparte fuera de la carpeta del proyecto. En una máquina sin Chrome: `PW_CHANNEL= npx playwright install chromium`.
- **`@axe-core/playwright` (MPL-2.0) solo como dependencia de desarrollo** para auditar accesibilidad. No se distribuye con la app; queda anotada en `THIRD_PARTY.md`. Es la única dependencia no MIT/Apache/BSD/OFL y nunca llega al navegador del usuario.
- **Solo `tsc -p` explícito** (dos tsconfig: app y node) en vez de `tsc -b`, para tener `noEmit` simple y ESLint con tipos (`parserOptions.project`).

### Netlify: costo cero con una salvedad importante (verificado en docs.netlify.com el 2026-12-20)

- El plan **Free** actual (basado en créditos) da **300 créditos al mes, fijos**, y no se pueden comprar extras ni añadir miembros. Si se agotan, **todos los sitios de la cuenta se pausan** ("Site not available") hasta el siguiente ciclo. Nunca hay cobro, pero la app se cae.
- Costos: **deploy a producción = 15 créditos** (≈ 20 por mes como tope), ancho de banda **20 créditos/GB**, peticiones **2 créditos por 10.000**, cómputo de funciones **10 créditos por GB-hora** (sin capa gratuita aparte). Deploy previews y branch deploys: 0 créditos. Las cuentas creadas antes del 4-sep-2025 pueden estar en plan *legacy* con otras reglas.
- Consecuencias de diseño: (1) en `DEPLOY.md` **no** se conecta cada push a un deploy de producción; se despliega a mano en hitos. (2) Fase 7: llamadas a IA **directas desde el navegador** siempre que el CORS lo permita; `llm-proxy` solo cuando haga falta (gasta cómputo). (3) **Tensión conocida para la Fase 8:** alojar el núcleo de ffmpeg.wasm (~30 MB, a verificar) en el propio sitio cuesta ancho de banda en cada primera descarga y choca con la regla "sin CDN externos". Se plantea al usuario al llegar a la Fase 8. Lo mismo aplica a los `.wasm` de onnxruntime que usa Whisper local (verificar tamaño en Fase 4).

### Marca y recursos

- **Repositorio git en la raíz del proyecto** (no en `app/`) para versionar también `brand/` y los documentos. Netlify usa *base directory* `app`. **Identidad de git local** al repositorio (`Tijo dev <dev@tijo.invalid>`), porque no había identidad global y no toco configuración fuera de la carpeta. El usuario puede cambiarla con `git config user.name/user.email`.
- **`brand/` es la única fuente de verdad.** `app/src/styles/tokens.css` se genera desde `brand/tokens.css` con **los mismos valores**; solo cambian el `@font-face` de Fascinate (su ruta `./fonts/*.ttf` no sirve en `src/styles`; apunta a `/fonts/Fascinate-Regular.woff2`, **sin TTF de respaldo**: woff2 lo admiten todos los navegadores actuales) y el formato (el script lo pasa por Prettier con la config del proyecto, así `format:check` pasa sin excepciones; Prettier pone los hex en minúsculas, que es el mismo color). Un test compara los colores de ambas copias y con `brand/tokens.json`, sin distinguir mayúsculas. El `tokens.json` aún dice `"name": "Filón"` (nombre antiguo): no se usa en nada generado.
- **Script `scripts/sync-brand.mjs`** (Node) genera todo lo derivado de `brand/` (tokens, fuentes, logos, favicons, imagen social) y **sus salidas se versionan**. No corre dentro de `npm run build`, así Netlify no necesita `sharp` ni `wawoff2`.
- **Fuentes:** DM Sans y JetBrains Mono en woff2 *variable*, subconjuntos `latin` y `latin-ext`, copiados desde `@fontsource-variable/*` (OFL); Fascinate TTF → woff2 con `wawoff2` (MIT). Todo self-host, sin CDN.
- **Logos como `<img src="/brand/…svg">`** (no se importan en JS). Las copias en `public/brand/` llevan **sin** el bloque `<metadata>` C2PA (≈ 4 KB de base64 por archivo); el dibujo es idéntico. Los originales en `brand/logos/` no se tocan.
- **ICO:** `sharp` no escribe `.ico`; el script arma un ICO con PNG incrustado (cabecera de 6 bytes + entrada de 16 + PNG).

### Producto y arquitectura de la interfaz

- **Tema por defecto: oscuro.** Los requisitos dicen "la app abre en tema oscuro" y también "respeta `prefers-color-scheme` solo si el usuario no eligió"; son lecturas que chocan. Elegí la regla de marca ("oscuro primero"): sin elección guardada se muestra oscuro, y "Sistema" es una opción explícita. Se cambia con `DEFAULT_THEME` en `src/config.ts`. Windows 11 viene en claro por defecto, y con la otra lectura el creador vería la marca "al revés" la primera vez.
- **Script de tema externo `public/theme-init.js`**, no inline, porque la CSP (`script-src 'self'`) bloquea scripts en línea. Evita el parpadeo del tema claro.
- **i18n propio y mínimo** (`t()` + contexto, claves tipadas desde `es.json`) en vez de i18next: pesa ~1 KB frente a ~40 KB y el presupuesto de JS de la landing es de 250 KB. Un test exige que `es.json` y `en.json` tengan exactamente las mismas claves.
- **Idioma por defecto `es`** (el producto es español primero); el cambio a `en` queda en el encabezado. Se guarda en `localStorage` (clave `tijo.locale`) junto al tema (`tijo.theme`) porque el script de tema necesita acceso síncrono. En la Fase 2 los ajustes completos van a IndexedDB.
- **Estado de UI con Zustand**; iconos como SVG propios (sin librería y sin emojis).
- **Estilos:** CSS global mínimo (`base.css`, `components.css`) + CSS Modules por componente/página. Sin Tailwind.
- **Presupuesto de JS de la landing (< 250 KB):** se mide en **gzip** (lo que viaja por la red); también se registra el tamaño sin comprimir en `PROGRESS.md`.
- **Sin service worker en la Fase 1.** Solo `manifest.webmanifest`. Un SW complicaría la futura configuración COOP/COEP y el cacheo de modelos; los requisitos lo permiten "solo si no complica".
- **`/app/*` con una pantalla provisional visible** ("llega en la Fase 2") y marca `TODO(fase 2)`, en vez de enlaces muertos.

### Despliegue y cabeceras

- **Una sola fuente de cabeceras: `app/public/_headers`** (Netlify la copia a `dist/`). `netlify.toml` lleva build, redirección SPA y carpeta de funciones. Un plugin de Vite (`vite-plugins/netlify-headers.ts`) aplica esas mismas cabeceras en `vite preview`, así la CSP real se prueba en local y en los tests e2e (si no, `vite preview` la ignora y los fallos solo aparecerían en producción). En `vite dev` no se aplica CSP porque el HMR de React usa scripts en línea.
- **CSP inicial estricta:** `default-src 'self'`; `connect-src 'self'` por ahora. Se añadirán los dominios de Hugging Face (Fase 4) y de las APIs de IA (Fase 7) **cuando se verifiquen**, no antes.
- **COOP/COEP diferidos a las fases 4 y 8** (`TODO(fase 4/8)`): nada de la Fase 1 puede probarlos (necesitan descargas reales de modelos y ffmpeg). Mientras tanto `crossOriginIsolated` será `false` y la página de diagnóstico lo dirá con honestidad. Plan: probar `require-corp` primero (compatible con Safari) y `credentialless` como alternativa.
- **URL del sitio:** `https://tijo.netlify.app` por defecto, o la variable `URL` que Netlify define en el build, o `VITE_SITE_URL`. Un plugin de Vite sustituye `__SITE_URL__` en `index.html` y genera `sitemap.xml` y `robots.txt` con URL absoluta. No he verificado que `tijo.netlify.app` esté libre: el usuario debe comprobarlo.
- **Redirección SPA** `/* → /index.html 200` en `netlify.toml`; los archivos estáticos existentes se sirven primero. Confirmado con `@netlify/redirect-parser`: la regla sale con `force: false`.
- **Validación con los analizadores oficiales de Netlify** (`@netlify/headers-parser`, `@netlify/redirect-parser`, instalados en un directorio temporal fuera del proyecto, no como dependencia): `public/_headers` y `netlify.toml` dan 0 errores y la CSP se lee tal cual (2026-12-20).

## Fase 2 (2026-12-20)

- **`idb` (ISC) + `zod` 4 (MIT).** `idb` da una capa tipada y pequeña sobre IndexedDB (descartado: Dexie, más grande). `zod` valida los `.tijo.json` importados (también servirá para la respuesta de la IA en la Fase 7). Los campos desconocidos se ignoran, así un archivo con datos de más no mete nada ajeno. `zod` e `idb` viajan en un trozo cargado solo para `/app`: la landing no los descarga.
- **Modelo de datos ampliado respecto al diseño inicial** (aditivo, ver `docs/FORMATO_PROYECTO.md`): `Project.source.kind` (`video|audio|transcript`), `Project.settings.engine` y `Project.settings.ideaCount` (las opciones de "Nuevo proyecto" los necesitan) y `StoredTranscript.raw` (la transcripción pegada, sin interpretar). `style` es una unión cerrada en vez de `string`.
- **Una sola conexión a IndexedDB por pestaña, que se cierra cuando otra la necesita** (`blocking` de `idb`): sin eso, "Borrar todos los datos" y cualquier subida de `DB_VERSION` se atascan mientras haya otra pestaña abierta. Tras cerrarse, la siguiente operación abre una conexión nueva.
- **Los videos de prueba se generan en un `globalSetup` de Playwright**, no desde cada worker, y el script escribe con nombre temporal + renombrado.
- **Una transacción por operación compuesta.** Crear, duplicar e importar comprueban el límite de proyectos **dentro** de la misma transacción que escribe (dos altas simultáneas no lo superan); eliminar borra proyecto, transcripción, ideas, audio y enlace de archivo juntos.
- **El almacenamiento no sabe de idiomas:** `duplicateProject(id, newName)` recibe el nombre ya traducido (la interfaz añade "(copia)"/"(copy)").
- **Transcripción pegada o soltada se guarda cruda** (`raw`) junto al proyecto; interpretarla es la Fase 3. **El botón se llama "Crear proyecto"**, no "Analizar", mientras no exista el análisis (decir "Analizar" sería engañoso).
- **Claves de API en IndexedDB** (`settings`), solo en el navegador, nunca en `.tijo.json` ni en el repositorio. El texto de privacidad dice "solo se usan para hablar con el proveedor que elijas"; hay que **revisarlo en la Fase 7** si se decide usar el proxy de Netlify (la clave pasaría por la función, aunque sin guardarse).
- **Validación nativa del navegador** en los campos numéricos (se quitó `noValidate`): sus mensajes son accesibles y no recortan valores en silencio. El recorte a 10–90 s queda además como defensa en el almacenamiento (`normalizeSettings`), probado en unitarias.
- **`<dialog>` nativo** para confirmar y renombrar, en vez de una librería: foco atrapado, Escape y devolución del foco gratis. Los eventos de arrastre de la zona de soltar se registran con `addEventListener` (no como props de JSX) para no declarar un `div` interactivo a los lectores de pantalla; el control accesible es el botón "Elegir archivo".
- **Archivo enlazado (File System Access):** el `FileSystemFileHandle` se guarda en IndexedDB, por id de proyecto. Es solo Chromium; sin él se avisa y hay que volver a elegir el video. Los permisos (`queryPermission`/`requestPermission`) se piden desde un gesto de la persona (`resolveHandle`).
- **Videos de prueba sintéticos** (`scripts/make-sample-video.mjs`, ffmpeg local, en `samples/`): 30 s para las pruebas normales y 130 min a 160×90 y 1 fps para probar el límite de la beta (tarda ~80 s la primera vez). Si no hay ffmpeg, esas pruebas se omiten.
- **`BrowserNotice` pasó de `<h2>` a un párrafo con título en negrita:** así puede ir antes o después del `<h1>` sin romper el orden de encabezados.

### Hallazgos durante la Fase 1 (2026-12-20)

- **El botón de idioma muestra "English"/"Español" con su propio `lang`, no "EN"/"ES".** axe-core marcó `label-content-name-mismatch` (WCAG 2.5.3): con `aria-label` distinto del texto visible, quien usa control por voz no puede decir "clic EN". Descartado: `aria-label` descriptivo + código corto.
- **Orden del CSS:** el CSS global (`.btn`, `.icon-btn`, con `display: inline-flex`) pisaba a los CSS Modules porque se cargaba después. Los estilos globales se importan primero en `main.tsx` y los selectores que alternan `display` por ancho llevan prefijo `.actions` para no depender del orden. Lo cazó la revisión visual de capturas, no las pruebas de comportamiento; por eso hay pruebas e2e de visibilidad por ancho (859/860 px).
- **La URL del sitio sale de `loadEnv`, no de `process.env`:** Vite no vuelca los archivos `.env*` a `process.env` mientras evalúa `vite.config.ts`, así que `.env.local` se ignoraba (afectaba a la Opción A de `DEPLOY.md`, que construye en local). `vite.config.ts` usa `loadEnv` y pasa la URL ya resuelta a `siteMeta(siteUrl)`. Prioridad verificada con builds reales: variable de entorno > `.env.local` > `URL` de Netlify > `https://tijo.netlify.app`.
- **`links` del pie se arma con una función pura `buildLinks(env)`**, para que las pruebas no dependan del `.env.local` de quien desarrolla.
- **`parseUserAgent` devuelve `name: null` cuando no reconoce el navegador**, y cada pantalla pone su traducción (`common.unknownBrowser`); antes devolvía la palabra "desconocido" en español.
- **Contraste en tema claro:** el hover de enlaces y del botón primario usa `--gold-deep` (con `--gold-bright` daba 4,36:1, menos de 4,5:1). Una prueba unitaria fija que el CSS use esos colores.
- **ESLint 9.39.5 está marcado por npm como "ya no soportado".** Lo mantengo porque `eslint-plugin-jsx-a11y` no admite ESLint 10; revisar cuando ese plugin lo soporte.
- **Presupuesto de JS de la landing:** 362,8 KB sin comprimir y 115,1 KB gzip (React + React Router + i18n de los dos idiomas). Se cumple el objetivo de 250 KB medido en gzip, no sin comprimir. Posible ahorro futuro: cargar `en.json` bajo demanda (~10 KB sin comprimir).
- **Plan de pruebas e2e:** Chrome instalado (`channel: 'chrome'`, Chrome 159 en esta máquina). Solo se probó Chromium; Firefox y Safari quedan sin probar.
- **Hooks del entorno (plugin `ecc`):** uno pide "hechos" antes de crear o editar cada archivo (más fricción que riesgo) y otro (`config-protection`) bloquea editar `eslint.config.js` y `.prettierignore`. No lo salté: pregunté al usuario antes de aplicar un cambio de una línea a `eslint.config.js` (arreglo de un error mío, sin quitar reglas) y evité tocar `.prettierignore` haciendo que el script de marca formatee su salida.
- **Gratis ≠ sin límites en IA gratuita (verificado el 2026-12-20):** Groq tiene plan gratuito (para Whisper `whisper-large-v3`: 10 peticiones/min, 100/día y 1.800 s de audio por hora según su página de límites) y Gemini API tiene capa gratuita, **pero en esa capa Google puede usar el contenido para mejorar sus productos**. El texto de ayuda lo dice. Esto se retoma en las fases 4 y 7.
