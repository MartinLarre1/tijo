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

> **Desde el 2026-12-22 Tijo se aloja en Cloudflare** (ver "Fase 7B"). Lo que sigue sobre Netlify, aquí y en las demás fases, es historial.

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

## Fase 3 (2026-12-21)

### Transcripciones y oraciones

- **Parser propio de SRT y VTT** (`core/transcript-parse.ts`), sin dependencias. Un solo lector por líneas sirve a los dos formatos: tiempos con coma o punto, horas opcionales, milisegundos de 1 a 3 dígitos, BOM, saltos de Windows, etiquetas (`<i>`, `<c.x>`, `<v Ana>`, `{\an8}`), entidades, `NOTE`/`STYLE`, identificadores y ajustes de cue. Los cues que no son habla (`[Música]`, `♪`) se descartan, uno sin duración recibe una mínima y los solapes se corrigen; cada arreglo deja un aviso que la interfaz cuenta al importar.
- **Subtítulos "rodantes"** (cada cue repite la última línea del anterior, como los de YouTube): se quita la parte repetida. Si los cues **se tocan sin solaparse** (lo habitual en YouTube) se exige repetir **al menos 2 palabras** para no comerse un "de" legítimo; si **se solapan**, basta 1. Un test lo detectó: mi primera versión solo fusionaba cues solapados y dejaba el texto duplicado.
- **Tiempos de palabra estimados** (`Transcript.wordTimings: 'estimated'`): un SRT/VTT solo da tiempos por cue; se reparte la duración del cue por el largo de cada palabra. Es lo mejor posible sin audio y la interfaz lo avisa en la transcripción. Whisper (Fase 4) dará tiempos exactos.
- **Un texto sin tiempos no se acepta** (`noTimings`): sin saber cuándo se dice cada frase no hay ideas con rango. Alinearlo con el audio es del editor (Fase 5) y el mensaje lo dice. No se guarda nada, así un archivo equivocado nunca borra las ideas actuales.
- **Las oraciones no dependen de cómo vengan agrupados los cues** (`core/sentences.ts`): se cortan por puntuación final, por pausas de más de 0,6 s (con ≥3 palabras dichas) y en `¿`/`¡`; una de más de 40 palabras se parte por su mayor pausa interna. Un cue de SRT casi nunca es una oración.

### Cómo se generan las ideas (sin IA, determinista)

- **Candidatos = ventanas de oraciones consecutivas** que empiezan y terminan en límite de oración y duran entre el mínimo y el máximo del proyecto (`core/segment.ts`). Se puntúan y se eligen de mayor a menor descartando los que se solapan más de la mitad con uno ya elegido. Una transcripción más corta que el mínimo se ofrece entera (si dura ≥ 5 s).
- **Puntaje** (`core/score.ts`, pesos en `DEFAULT_SCORE_CONFIG`, comentados y editables): gancho 22, densidad 14, cierre 12, autonomía 12, cortes limpios 10, energía de audio 10 (hoy no existe: **su peso se reparte entre los demás**, no cuenta como cero), ritmo 8, pausas largas 8, muletillas 8, duración 6. Más descuentos ×0,8 si empieza a media idea ("y…", "eso…", "desde entonces…") y ×0,85 si termina cortado. El estilo del proyecto (didáctico, divertido, opinión, historias) solo cambia pesos.
- **Revisé a mano las ideas del guion de prueba de 3 minutos y ajusté** (las referencias están fijadas en `tests/unit/ideas.test.ts`): (1) "siempre/nunca" eran "ganchos" y puntuaban 1; ahora son una señal débil (0,5). (2) `un/una/uno/one` contaban como cifras ("Un micrófono…" salía con "cifra"); fuera. (3) Una última frase corta valía 0,7 de cierre y premiaba una idea de 59 s que terminaba en el arranque del tema siguiente; baja a 0,45 y ya no da razón. (4) Nuevo criterio de **cortes limpios**: premiar empezar y terminar en una pausa (los cambios de tema del guion son pausas de 1,8–2,2 s, y cortar en silencio evita pisar palabras al editar). (5) Las razones se muestran por informatividad fija (gancho, cifras, densidad, cierre, cortes, ritmo, autonomía, habla limpia, duración), no por peso: antes "se entiende sin ver lo anterior" y "habla limpia", que casi cualquier clip cumple, desplazaban a "trae cifras concretas".
- **Riesgo que dejo escrito:** el afinado salió de **un guion sintético en español** que escribí yo (`scripts/make-fixtures.mjs`) y de uno corto en inglés. Con habla real (muletillas, frases a medias, otro estilo) los pesos casi seguro piden otro ajuste. Lo honesto es probar con transcripciones reales tuyas y retocar `DEFAULT_SCORE_CONFIG`.
- **Razones y etiquetas se guardan como códigos `@…`** (`core/reasons.ts`) y la interfaz las traduce (es/en); un texto sin `@` (futura IA) se muestra tal cual. Así cambiar de idioma cambia también las ideas ya guardadas.
- **`Idea.favorite` es una marca aparte del `status`**: una idea puede ser favorita y estar en la cola de exportación. El estado heredado `'favorite'` se sigue leyendo (`core/idea-actions.ts`). Una idea está "sin tocar" si es automática, nueva, sin favorita ni ediciones y su título sigue siendo `makeTitle(gancho)`: **renombrar cuenta como tocar** sin añadir un campo al esquema (si algún día cambia `makeTitle`, las ideas se conservan: el lado seguro).
- **Cantidad:** automática ≈ 18 por hora (entre 4 y 30). El control de sensibilidad (5 niveles) multiplica por 0,5 / 0,75 / 1 / 1,5 / 2 y solo **rehace las ideas sin tocar**; favoritas, elegidas, descartadas, renombradas y manuales se quedan. "Pedir más ideas" conserva **todas** y añade ≈ 50 % más (mínimo 3) que no se solapen con lo existente. Respetan el tope del plan (100 por proyecto en la beta).
- **El gancho se muestra aparte del título solo cuando el título ya no lo repite** (tras renombrar la idea, o si el título quedó recortado). Los requisitos piden gancho en la tarjeta, pero con las ideas por reglas el título **es** la primera frase: mostrarlos siempre repetía el mismo texto. En la Fase 7 los ganchos y títulos de la IA serán distintos y saldrán siempre. La primera versión omitía el gancho por completo; lo señaló la revisión del asesor, y ni axe ni un e2e lo habrían detectado.
- **Un análisis se confirma de una sola vez, al final** (`storage/db.ts: commitIdeas`, una transacción sobre proyectos, transcripciones e ideas). Hasta entonces no se escribe nada: **cancelar o fallar deja el proyecto exactamente como estaba**, incluida la transcripción. La primera versión guardaba la transcripción nueva y borraba las ideas *antes* de analizar, así que cancelar un reemplazo dejaba el proyecto sin ideas mientras la pantalla decía "tus ideas anteriores siguen como estaban" (falso). Ahora una transcripción nueva se interpreta en memoria (`prepareTranscript`) y se guarda junto con sus ideas al terminar.
- **Al confirmar se releen las ideas de la base, no las del inicio del análisis.** El análisis largo (~1,6 s para 2 h, más los 450 ms de la sensibilidad) se cruza con lo que la persona hace: marcar una favorita, renombrar, otra pestaña. La primera versión escribía `[conservadas al empezar + nuevas]` y borraba el resto: una favorita marcada a mitad se perdía y un cambio sobre una idea ya conservada se pisaba con la copia vieja. Ahora se conserva lo que esté tocado **en ese momento** (en su última versión) y se descarta lo nuevo que choque o no quepa en el tope. Cuatro pruebas lo cubren y **fallan si se vuelve a usar la foto vieja** (lo comprobé con una mutación).
- **Un cambio de sensibilidad hecho durante un análisis espera su turno** (se aplica al terminar) en vez de descartarse en silencio dejando el control en un nivel que no corresponde a las ideas. No lo bloqueé con `disabled`: un control que se deshabilita al usarlo le quita el foco a quien lo maneja con las flechas.
- **Con el texto guardado y sin analizar** (por ejemplo, tras cancelar el primer análisis) se ofrece "Buscar ideas" en vez de mostrar "No encontramos ideas con estos ajustes", que solo sale cuando de verdad se buscó y no hubo.

### Rendimiento

- **~0,8 s por hora de transcripción** (medido: 0,6 h → 0,5 s, 2 h → 1,6 s, 4 h → 3,1 s; crece de forma lineal). El límite de la beta es 120 min. En vez de un Web Worker, el proveedor **puntúa por tandas de 25 ms cediendo el hilo** (`providers/ideas/heuristic.ts`): la pantalla sigue viva, el progreso es real y **Cancelar** funciona (probado con 3 h de transcripción). Un worker queda para la Fase 4 si hace falta (Whisper ya lo necesitará). `generateIdeas` se partió en `planIdeas` + puntuar + `finishIdeas` para esto; la versión síncrona sigue siendo la que usan las pruebas.
- **`fill()` de Playwright se cuelga con textos grandes** (17 KB → 2 s, 95 KB → más de 25 s, crece mucho más que lineal), pero **no es de la app**: asignar el valor y que React reaccione tarda 3 ms y un **pegado real de 280 KB** (portapapeles + Ctrl+V) tarda 376 ms. Lo medí antes de tocar nada. El test del análisis largo asigna el valor con el setter nativo y el evento `input`.
- **El JS de la landing subió a 123,6 KB gzip** (antes 119,6 KB): los textos de la pantalla de ideas van en los JSON de i18n, que viajan en el paquete principal con los dos idiomas. Sigue por debajo de 250 KB. Si molesta, cargar `en.json` bajo demanda (ya anotado en los hallazgos de la Fase 1).

### Pantalla de ideas

- **El análisis corre dentro de `/app/p/:id`**, con progreso y cancelación, en vez de una ruta `/procesando`. Con una transcripción dura de segundos; la ruta propia llega en la Fase 4, cuando la transcripción de un video sea larga (`TODO(fase 4)` en `routes.tsx`). Un proyecto creado con el texto pegado se analiza **una sola vez** al abrirlo.
- **El video se reabre sin pedir permiso al cargar** (`resolveHandle(handle, { interactive: false })`): pedirlo necesita un clic. Si el permiso está pendiente se ve "Reconectar el video"; si no hay enlace (Firefox/Safari) o el archivo se movió, "Elegir el video". `resolveHandle` ahora también captura errores del permiso. El panel del video está **siempre** visible (también sin transcripción), si no era imposible reconectar un video antes de importar una.
- **Pista de subtítulos generada** desde la transcripción (`core/vtt.ts`, URL local `blob:`, que el CSP ya permitía): la vista previa muestra los subtítulos y el `<video>` cumple la regla de accesibilidad de pistas. Se comprobó en Chrome que la pista carga los 8 cues.
- **Vista previa = ir al inicio y reproducir hasta el final** de la idea (se detiene sola). **Espacio** solo actúa si el foco no está en un botón, enlace, resumen o el propio video (ahí ya hace lo suyo). En una búsqueda activa el extracto se centra en la primera coincidencia y la resalta.
- **Orden del HTML:** la lista va antes que el panel del video (tabulación) y en pantallas angostas se muestra el video arriba con `order: -1`; la transcripción va en un `<details>` (abierto en escritorio, cerrado en móvil) para no meter ~40 paradas de tabulación. La región con scroll de la transcripción lleva `tabIndex={0}` con una desactivación puntual y comentada de `jsx-a11y/no-noninteractive-tabindex` (axe exige poder enfocarla con el teclado; la regla de lint pide lo contrario).
- **Las razones/etiquetas del filtro salen de las ideas existentes** (`availableTags`), no de una lista fija.

### Pendiente a propósito

- **Editar el recorte y dividir una idea** → Fase 5 (`TODO(fase 5)` en `IdeaCard.tsx`). **La energía de audio** (criterio ya cableado) → Fase 4. **Exportar la cola** (`status: 'selected'`) → Fase 6.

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

## Cambios pedidos fuera de las fases (2026-12-21)

- **Eslogan: "Creemos juntos"** (es) y "Let's create together" (en), a pedido del usuario. Sustituye a "De un video largo, muchos Shorts" en el hero, el pie, `<title>`, `og:title`, `twitter:title`, el manifiesto, `package.json`, el README y las pruebas de humo. Descarté dejar la frase vieja como subtítulo: el subtítulo del hero ya explica qué hace Tijo, y `meta.description` y los textos de Open Graph también. La traducción al inglés es mía (el usuario solo dio la española).

## Fase 4 (2026-12-21)

### Verificado antes de depender de ello (2026-12-21)

- **transformers.js es la 4.3.2 (Apache-2.0), no la 3.x que recordaba.** Leí su código en `node_modules` (pipeline de reconocimiento de voz, `generate` de Whisper, `env`) antes de usarla. Cuatro hallazgos cambiaron el diseño:
  1. Por defecto pide ONNX Runtime (un `.mjs` y un `.wasm` de 27 MB) a **jsDelivr** (`cdn.jsdelivr.net/npm/onnxruntime-web@<versión -dev>`): rompe "sin CDN externos". → Se sirven desde nuestro propio sitio con imports `?url` de Vite (nombre con hash, `/assets/*`, caché inmutable de un año) y `env.backends.onnx.wasm.wasmPaths`. Solo se publica el par `asyncify` (el que transformers.js usaría), no las cuatro variantes.
  2. Con `useWasmCache` (activo por defecto) convierte ese módulo en una URL `blob:` y lo importa: nuestra CSP (`script-src 'self'`) lo rechaza. → `env.useWasmCache = false` y se deja la caché HTTP normal. Descarté permitir `blob:` en `script-src` (más débil).
  3. `return_timestamps` sin `max_new_tokens` activa un bucle de búsqueda (`_generate_with_seek`) que decodifica varias veces por ventana: contar los avisos del `streamer` daba 6 eventos para 3 ventanas, así que **no hay forma fiable de saber el avance** si se le pasa audio largo. → Se trocea el audio aquí (ventanas de 30 s con 5 s de contexto a cada lado, `core/whisper-windows.ts`) y se llama al pipeline una vez por ventana: avance exacto y cancelación entre ventanas; el `streamer` sirve solo para cancelar a mitad de una.
  4. **No detecta el idioma.** Sin `language` imprime "No language specified - defaulting to English" y fuerza inglés: con voz en español el texto salía como galimatías (**99 % de palabras erróneas**). Lo vi con la prueba e2e con el modelo real; mis pruebas con dobles no podían verlo. → Se le pregunta al modelo: un solo paso del decodificador sobre la ventana de 30 s con más voz del primer bloque, y se lee qué token de idioma elige (`handleDetectLanguage` en el worker). Se **vota** con una muestra de varios tramos (la parte con más voz del primer, del medio y del último bloque; con un solo bloque, las 3 partes con más voz), porque una intro con música fuerte engañaría a una muestra única; gana el más votado y, en un empate, el primero. Si no decide, se usa el idioma de la interfaz; nunca se deja sin idioma. La pantalla muestra el idioma con el que transcribe, para que se note si se equivocó.
- **Modelos:** `onnx-community/whisper-tiny_timestamped` y `whisper-base_timestamped` (las únicas versiones con tiempos por palabra), fijadas por commit (`517244293732…`, `608c49e61301…`) para que un cambio en Hugging Face no rompa Tijo en silencio. Tamaños leídos de la API de HF: CPU (8 bits) tiny ≈ 46 MB y base ≈ 82 MB; GPU (codificador fp32 + decodificador 4 bits) tiny ≈ 124 MB y base ≈ 211 MB.
- **Hugging Face y CORS (con `curl`):** `huggingface.co` responde con `Access-Control-Allow-Origin` igual al origen que pregunta (`Vary: Origin`); los archivos grandes redirigen a `us.aws.cdn.hf.co` con `*`. Por eso `connect-src` admite `huggingface.co`, `*.huggingface.co` y `*.hf.co`, y un `fetch` en modo CORS funciona bajo COEP. Confirmado después en Chrome real con el modelo real.
- **COOP `same-origin` + COEP `require-corp`** (en `public/_headers`), probado en Chrome real: la página queda `crossOriginIsolated`, ONNX Runtime usa 4 hilos y el modelo se descarga sin errores. Medido (`base`, 56 s de audio): **1 hilo 1,28× tiempo real, 4 hilos 1,92×** (~1,5× más rápido) con resultado idéntico. Descarté `credentialless` porque Safari no lo entiende. Todo `fetch` de las APIs de IA de la Fase 7 será CORS, así que COEP no debería estorbar (se verificará entonces).
- **Netlify y el tamaño del wasm (NO verificado):** no encontré un límite por archivo en la documentación oficial; personal de Netlify solo **recomienda** no pasar de 10 MB por archivo (foro, 2025-05). El `.wasm` de ONNX Runtime pesa **26,9 MB** (6,8 MB comprimido). Sin desplegar (necesita tu login) no puedo saber si el despliegue lo acepta. Si falla: plan B es el build `jspi` (16,8 MB, solo Chrome 137+) o servir ese archivo desde otro sitio gratuito, lo que exigiría añadirlo a la CSP. Está en tus pruebas manuales.
- **mediabunny 1.66.8 (MPL-2.0):** excepción **deliberada** a "licencias permisivas". Es copyleft de nivel de archivo y se usa sin modificar; las alternativas eran ffmpeg.wasm (LGPL/GPL, 30 MB y lento) o decodificar el archivo entero en memoria. Lo decodifica con WebCodecs (hardware/nativo), lee con `File.slice` y soporta MP4, MOV, MKV, WebM, MP3, WAV, OGG, FLAC. Anotado en `THIRD_PARTY.md`.
- **Licencia de los modelos:** los pesos originales (`openai/whisper-tiny|base`) son Apache-2.0; las fichas de las conversiones `onnx-community/*_timestamped` **no declaran licencia**. Lo anoto tal cual en `THIRD_PARTY.md`.

### Mediciones reales (voz sintética de Windows; Chrome 159, GTX 1650 SUPER, 12 hilos lógicos)

La voz es la de Windows (SAPI: Sabina es-MX y Helena es-ES) leyendo el guion de 3 min de la Fase 3 (489 palabras con muletillas). SAPI avisa cuándo empieza **cada** palabra: es la verdad. La comprobé con el audio: para palabras que siguen a una pausa, el inicio real y el de SAPI difieren una mediana de **0,005 s**. (Un detalle: SAPI mide posiciones como si el audio fuera de 16 kHz; con un WAV a 22 kHz salían corridas 1,38×; por eso las muestras se generan a 16 kHz.) **Es una cota optimista: una voz humana, un micrófono y una habitación son más difíciles.**

| 56 s de voz, español | Velocidad (× tiempo real) | Palabras erróneas | Retraso mediano del inicio de palabra |
|---|---|---|---|
| tiny, CPU 4 hilos (8 bits) | 3,3× | 20–26 % (dos corridas) | +0,335 s |
| **base, CPU 4 hilos (8 bits)** | **1,9×** | **9,9 %** | **+0,175 s** |
| base, CPU 1 hilo | 1,3× | 9,9 % | +0,175 s |
| tiny, GPU (fp32 + 4 bits) | 0,8× | 11,8 % | +0,315 s |
| base, GPU | 1,8× | 9,2 % | +0,17 s |

| 313 s de voz (2 bloques de audio) | Velocidad | Palabras erróneas | Retraso mediano |
|---|---|---|---|
| base, CPU 4 hilos | 1,98× (158 s) | 6,5 % (819 palabras, 774 idénticas) | +0,165 s |
| base, GPU | **0,41× (770 s)** | 5,6 % | +0,16 s |

Con la corrección del retraso aplicada, medido en la **aplicación real con el modelo real** (idioma "Autodetectar"):

| Audio → interfaz | Idioma que dejó | Palabras erróneas | Error mediano del inicio de palabra | p90 |
|---|---|---|---|---|
| 60 s en español → interfaz en español | `es` | 11,8 % | +0,010 s | 0,115 s |
| 5 min en español (2 bloques) → español | `es` | 6,2 % | −0,005 s | 0,105 s |
| **60 s en español → interfaz en inglés** | `es` | 11,8 % | +0,010 s | 0,115 s |
| **60 s en inglés (voz Zira) → interfaz en español** | `en` | 5,1 % | +0,020 s | 0,160 s |

Las dos filas en negrita son las que prueban que **el idioma lo decide el modelo y no el respaldo** (idioma de la interfaz): si la detección devolviera `null`, saldría el idioma contrario y fallarían. Mi primera versión de la prueba real no los distinguía (con audio y interfaz en español, una detección rota y una correcta dan lo mismo): lo señaló la revisión del asesor. La fila en inglés es además una muestra **fuera de la de calibración** de `timeShiftSeconds` (otra voz y otro idioma): el error mediano se queda en +0,02 s. Siguen siendo voces sintéticas.

### Decisiones

- **CPU por defecto, no WebGPU** (los requisitos dicen "WebGPU si hay"): con tiempos por palabra la GPU fue **4,9 veces más lenta** que la CPU de 4 hilos en 5 min (0,41× contra 1,98×), porque hay que devolver las atenciones cruzadas desde la GPU en cada paso. El código de WebGPU sigue (detección con `requestAdapter()` y no solo `'gpu' in navigator`, descartando adaptadores de software; reintento en CPU si falla) y se activa con `new LocalWhisper(modelo, 'auto')`. Vale la pena repetir en una GPU más potente. Diagnóstico muestra el estado de WebGPU y dice por qué no se usa.
- **`base` por defecto, no `tiny`:** `tiny` en CPU se equivoca en 20–26 % de las palabras (la cuantización a 8 bits lo daña) y `base` en ~10 %; cuesta 1,7× más tiempo y 36 MB más de descarga. `tiny` queda como opción rápida.
- **Corrección del retraso de palabra por modelo** (`timeShiftSeconds` en `providers/transcription/models.ts`: tiny 0,32 s, base 0,17 s). Los modelos `_timestamped` marcan cada palabra después de cuando suena: sin corregir, cortar un Short en `word.start` se comería el comienzo de la palabra. Está calibrada con **una sola fuente (voz sintética)**; si con voz humana el retraso real es menor, los inicios quedan algo adelantados (seguro: sobra un poco de aire); si es mayor, queda como estaba. Es un número a revisar con tu voz.
- **Bloques de 5 min con 2 s de solape**: cada bloque lee 1 s extra a cada lado y solo conserva las palabras de su núcleo (por punto medio); una palabra que cae justo en el corte y se ve en los dos se quita una vez (`mergeBlocks`). Dentro de cada bloque, la misma regla a escala de ventanas de 30 s. Probado: 650 s → exactamente 650 palabras en orden, ninguna repetida ni perdida en las costuras.
- **El audio se coloca por su marca de tiempo**, no "a continuación del anterior": si faltan muestras o la pista empieza tarde queda silencio en el hueco y no hay deriva acumulada. Es lo que resuelve "deriva de tiempos entre bloques".
- **Remuestreo propio a 16 kHz** (`core/resample.ts`, sinc con ventana de Blackman, filtro anti-aliasing): los workers no tienen `OfflineAudioContext`. 0,7 s por bloque de 5 min. Probado con tonos (frecuencia y volumen conservados, 12 kHz atenuado más de 40 dB al bajar a 16 kHz).
- **Energía del audio** = RMS de cada 0,1 s en dBFS (una hora son 36 000 valores). El puntaje usa el **percentil** de la sonoridad del clip (percentil 75 de sus tramos, para ignorar pausas) entre todos los tramos de igual duración del mismo video; así un video grabado bajito y otro fuerte se comparan igual. `score.ts` ya mapeaba 0,3 a 0 y 0,8 a 1. Si el audio es muy corto (< 20 s) o suena todo igual (< 3 dB de diferencia) devuelve `null` y el peso se reparte entre los demás criterios (empates por rango medio, no por `<=`: con `<=` un clip silencioso salía en el percentil 59).
- **Persistencia por bloques = excepción deliberada a "no escribir nada hasta el final" de la Fase 3.** Cada bloque de audio y cada bloque transcrito se guarda en cuanto está listo (es lo que permite pausar y reanudar); las **ideas** siguen confirmándose de una sola transacción al final (`commitIdeas`), así un trabajo a medias nunca deja ideas a medias. IndexedDB pasa a la **versión 2** con migración (vacía el almacén `audio` de la Fase 2, que nunca se llegó a usar).
- **Cancelar descarta, Pausar conserva**: "Pausar y continuar después" para y deja lo hecho; "Cancelar" pide confirmación y borra el audio y lo transcrito. **Salir de la pantalla equivale a pausar.** Cerrar la pestaña pierde solo el bloque en curso (≤ 5 min de audio).
- **Reanudar sin volver a elegir el video cuando el audio ya está todo extraído** ("reanudar desde la última etapa completa"): `processProject(id, null, …)` sigue con el audio y la duración guardados y no toca el archivo; si el audio no está completo devuelve `needsFile`. Sin esto, cualquier navegador sin File System Access obligaría a elegir de nuevo un archivo de varios GB sin necesidad. Si sí se da un archivo, se valida igual que antes (tamaño, duración).
- **Reanudar solo mezcla lo que es compatible:** el audio guardado se reutiliza si coincide el tamaño del archivo, la duración (±0,5 s) y la cantidad de bloques; los bloques transcritos, si fueron del mismo motor. Si no, se empieza de cero en lugar de mezclar dos orígenes. Al reanudar, el idioma ya usado se reutiliza (no se vuelve a detectar).
- **Una transcripción de Whisper no tiene texto original** (`raw`): `StoredTranscript.raw` y `PreparedTranscript.raw` pasan a ser opcionales. Sus tiempos son exactos (`wordTimings` ausente).
- **Filtros de alucinación mínimos** (`cleanWords`): se quitan marcas de sonido (`[Música]`, `♪`), el crédito inventado de Amara.org y un bucle de la misma palabra (≥ 6 seguidas). **No** se borran frases como "gracias por ver el video" aunque Whisper las invente en un silencio, porque un creador sí las dice de verdad: perder habla real es peor que conservar una alucinación. Las ventanas de silencio (< -60 dBFS) no se transcriben.
- **Wake Lock** (`navigator.wakeLock`) mientras se procesa, para que el equipo no apague la pantalla en una transcripción larga. Si el navegador no lo ofrece, sigue sin él.
- **Los motores Groq y OpenAI siguen para la Fase 7.** Si un proyecto los usa, la pantalla lo explica y ofrece "Usar Whisper local". La interfaz `TranscriptionProvider` ya los admite (detectar idioma es opcional: un motor remoto lo hace solo).
- **Duplicar un proyecto no copia el audio** (una hora son ~115 MB): la copia puede volver a extraerlo. El audio extraído se queda en el navegador tras transcribir (lo usará el editor de la Fase 5 para la onda); se borra con el proyecto.
- **Pruebas:** las e2e normales sustituyen el script del worker de Whisper por uno falso interceptando la petición (`tests/e2e/helpers/fake-whisper.ts`), así **el código de la aplicación no tiene ningún "modo de prueba"** y aun así se ejercita de verdad la lectura de audio con WebCodecs, los bloques, el guardado y las pantallas. La prueba con el **modelo real** es opcional (`TIJO_E2E_WHISPER=1`, descarga ~82 MB). Un `vite preview` huérfano de una corrida anterior servía la CSP vieja sin COOP/COEP (lee `_headers` una sola vez al arrancar): lo detuve por su PID antes de probar.

## Fase 5: editor de clip (2026-12-21)

- **"Se reflejan en la exportación" hoy significa:** el `.tijo.json` exportado, las tarjetas, los marcadores, el orden por duración y la vista previa. EDL, XML, SRT y MP4 no existen todavía (Fases 6 y 8). Para que no se olviden, hay **una sola forma de leer el tramo** (`clipRange`) y el significado de cada campo está en `docs/FORMATO_PROYECTO.md`.
- **La propuesta original no se toca:** el recorte vive en `edits` y "Volver al original" siempre es posible. Si las ediciones quedan iguales a las de partida no se guarda nada, así abrir el editor y salir no marca la idea como tocada.
- **Un clip es un solo tramo** (inicio y fin). No hay cortes internos (quitar una frase del medio): el modelo de datos previsto no los tiene y afectarían a todos los exportadores.
- **Ajuste a palabras:** el corte deja 0,08 s antes y 0,15 s después de la palabra, y como máximo la mitad del silencio, para no pisar a la vecina. "Tiempo exacto" lo apaga y trabaja en milisegundos. Mínimo 1 s por clip.
- **Corregir subtítulos por palabra y no por bloque:** los bloques cambian al mover el recorte o la letra. El texto escrito se alinea con las palabras originales (subsecuencia común más larga), así las que no cambiaron conservan su tiempo.
- **El puntaje no se recalcula al mover el recorte**: se avisa que es del fragmento original. Recalcularlo en cada ajuste haría saltar el orden de las ideas. La segunda parte de una división sí tiene puntaje, título y razones propios.
- **Duplicar y dividir crean ideas `manual`**, que un nuevo análisis no borra. Respetan el tope de ideas del plan en la misma transacción que las guarda. Dividir guarda también los ajustes pendientes de la primera parte; la segunda hereda el encuadre, los subtítulos y sus correcciones, pero no el gancho escrito.
- **Cambiar la transcripción descarta todas las ideas anteriores** (regla de la Fase 3), y con ellas sus correcciones de subtítulos: por eso es seguro guardarlas por índice de palabra.
- **El editor funciona sin video:** un reloj propio mueve los subtítulos. La onda sale del audio que dejó la Fase 4 o, si no hay, se lee del archivo solo alrededor del clip. Sin ninguno de los dos, la línea de tiempo muestra dónde hay palabras.
- **El video elegido a mano se recuerda entre pantallas** (solo en memoria, hasta recargar): sin eso, en navegadores que no guardan la ubicación había que elegirlo otra vez al pasar de las ideas al editor.
- **Deshacer:** un arrastre o una serie rápida de cambios del mismo control es un solo paso. Dentro de un campo de texto, Ctrl+Z es el del campo. El historial no se guarda al salir.
- **"Seguir al rostro" pasa a la Fase 9** (`TODO(fase 9)`): necesita un detector de caras en el navegador (más descarga) y un encuadre que cambie con el tiempo, que `crop` no puede guardar.
- **Alinear un texto sin tiempos pasa a la Fase 9:** el aviso de la interfaz ya no promete que el editor lo haga.
- **Finales en el aire (reporte del usuario: un clip terminaba en "did you say...").** Unos puntos suspensivos seguidos de minúscula ya no cierran la oración, y un clip que termina en "..." cuenta como cortado. También cuenta como cortado si termina en 4 palabras o menos que no son una conclusión y la persona sigue hablando en menos de 0,4 s. Probé además quitar el premio a toda última frase corta: empeoraba las ideas revisadas a mano y se descartó. No resuelve un cierre de 5 palabras o más que abre el tema siguiente ("Ahora hablemos de la luz."). Con voz sintética, Whisper no puso "...": la causa exacta del caso del usuario no está confirmada.

## Fase 6: exportación (2026-12-21)

### Verificado antes de depender de ello (2026-12-21)

- **XML de Final Cut 7** (documentación de Apple, "Final Cut Pro XML", archivo de developer.apple.com): `<rate>` = `<timebase>` entero + `<ntsc>` (×1000/1001); `in`/`out` son del archivo y `start`/`end` de la secuencia; el primer cuadro de `start`/`in` es 0 y el de `end`/`out` es 1, o sea que la salida es exclusiva y `end − start = out − in`; `<pathurl>` empieza por `file://localhost/` con los caracteres no válidos escapados; `<link>` con `linkclipref`. En el DTD, `<file>` admite estar vacío y los ejemplos de Apple nombran un archivo solo por su id (`<file id="…"/>`); el DTD no explica cómo se resuelve, así que se define entero la primera vez, que es lo habitual.
- **Basic Motion:** Apple muestra `effectid basic`, `scale` (0–1000) y `center` con `horiz`/`vert`, pero **no documenta las unidades de `center`** (la página de elementos dice −100 a 100; sus ejemplos usan fracciones chicas). Se escribe como fracción del tamaño de la secuencia y queda marcado como mejor esfuerzo, con prueba manual en DaVinci.
- **EDL CMX 3600:** no conseguí la especificación (el PDF no se pudo leer). Sigo al pie de la letra la plantilla de los requisitos. Una guía de 1995 (edlmax.com) muestra que varias líneas de un mismo corte comparten número de evento (V y A) y que el carrete tiene hasta 8 caracteres.
- **Editores (búsqueda en sus sitios oficiales):** Premiere importa XML con Archivo > Importar y reconecta con "Vincular medios" (helpx.adobe.com, la página no se pudo abrir: 403; los pasos salen de los resultados de búsqueda del sitio). Final Cut Pro actual importa **FCPXML**, no el XML de FCP 7 ni EDL (support.apple.com, "Use XML to transfer projects"). DaVinci Resolve: Archivo > Importar línea de tiempo (guías de Blackmagic; los nombres de menú cambian entre versiones). CapCut escritorio importa SRT en Subtítulos > Añadir subtítulos > Importar archivo (capcut.com/help) y no menciona XML ni EDL.
- **fflate 0.8.4 (MIT)** para el ZIP y **fast-xml-parser 5.12.1 (MIT)** solo como dependencia de desarrollo para validar el XML (`npm view`, 2026-12-21).

### Decisiones

- **Todo sale de un plan en cuadros** (`core/export/plan.ts`): la entrada y la salida de cada clip se redondean una sola vez y la línea de tiempo se acumula en cuadros enteros. Así EDL, XML y SRT coinciden y no puede haber huecos, solapes ni deriva.
- **Timecode non-drop siempre.** Las tasas NTSC se guardan como base nominal + `ntsc` (como el XML), no como decimal. En 29,97 una hora real se rotula 00:59:56:12; no se ofrece drop-frame (los editores importan bien el non-drop, solo cambia cómo se rotula).
- **La tasa detectada se "engancha"** a la estándar más cercana si difiere menos de 0,07 % (mediabunny da el promedio de paquetes: 29,96 o 30,01). Si no se parece a ninguna (video de tasa variable de celular) o no se midió (proyecto de solo transcripción), **hay que elegirla**: sin tasa no se genera nada.
- **Los tiempos de origen suponen que el archivo empieza en 00:00:00:00.** Tijo no lee el timecode grabado por la cámara. Se avisa en la interfaz y está en la lista de pruebas manuales.
- **"Una secuencia" es vertical 9:16** aunque algún clip sea 1:1 o 4:5 (una secuencia tiene un solo tamaño). "Una secuencia por clip" respeta el formato de cada uno. Resoluciones: 1080 o 720 de ancho.
- **"Ver todo el video"** (contener) se exporta como escala para que entre entero, **sin** el fondo desenfocado: se avisa en "Lo que no viaja".
- **Proyectos de solo audio:** sin pista de video, y el EDL solo con líneas A. **Proyectos de solo transcripción:** se exportan igual (la prueba de humo lo pide), con 1920×1080 supuesto y el nombre de la transcripción **sin extensión** como medio, para que el editor no intente usar el `.srt` como video.
- **El navegador no conoce la carpeta del video:** `pathurl` lleva solo el nombre. Por eso la guía de reconexión es parte de la pantalla y va en `LEEME.txt` dentro del ZIP.
- **Handles:** 0 a 10 s por lado, recortados al video. Los SRT cuentan desde el primer cuadro **con** el handle, para que el subtítulo caiga bien sobre el clip tal como queda en la línea de tiempo.
- **SRT/VTT:** los mismos subtítulos del editor (`buildCaptions`, con las correcciones) con 2 líneas de hasta 42 caracteres y al menos 1 s cuando hay sitio. Sin el gancho (es un título). En "una secuencia" se agrega también un SRT de toda la secuencia.
- **CSV con `;` y BOM UTF-8:** así Excel en español abre cada dato en su columna y con tildes; Sheets y LibreOffice lo detectan. Tiempos como `HH:MM:SS.mmm` (sin decimales que una planilla pueda leer distinto). Las celdas que empiezan por = + - @ llevan un apóstrofo delante (inyección de fórmulas).
- **Nombres de archivo:** plantilla `{proyecto}_{n}_{titulo}`, sin tildes ni símbolos (seguro en Windows), y sin repetir: en un ZIP el segundo pisaría al primero.
- **El orden de la cola se guarda en cada idea (`exportOrder`)**, no como lista de ids en el proyecto: al importar un `.tijo.json` las ideas reciben ids nuevos y una lista de ids quedaría rota. Los ajustes de exportación se guardan en el proyecto (`exportSettings`). Los dos campos son opcionales: no hace falta migración ni subir la versión del formato.
- **Reordenar:** arrastrar, o los botones de subir y bajar (teclado y lectores de pantalla), con un aviso de dónde quedó cada clip.
- **fflate se carga solo al armar el ZIP** (import dinámico), para no sumar peso a otras pantallas.
- **Al descargar, el proyecto pasa a la etapa `done`.**
- **FCPXML (opcional, experimental) no se hizo.** Se muestra como "Próximamente" junto con los MP4 (Fase 8). La guía de Final Cut lo dice con honestidad.
- **El validador (`npm run validate:xml`) es un `.ts` que Node 24 ejecuta directo**, sin compilar. Revisa los archivos esperados y acepta rutas de archivos reales.

## Fase 7: IA opcional (2026-12-22)

### Verificado antes de depender de ello (2026-12-22)

- **CORS** (curl y Chrome con una clave inventada): Anthropic (con la cabecera `anthropic-dangerous-direct-browser-access`), OpenAI, Gemini y Groq aceptan llamadas directas, también en las respuestas de error. Gemini contesta **400**, no 401, a una clave mala. `retry-after` no siempre se puede leer desde el navegador: también se busca en el mensaje.
- **Modelos y precios:** en `app/src/providers/models.ts`, de las páginas oficiales. Gemini 3.8 Flash cuesta la mitad hasta el 2026-12-31; se usa el precio posterior.
- **Groq, límites base:** 8.000 tokens por minuto (modelos `gpt-oss`) y 1.800 s de audio por hora (Whisper).
- **Audio:** 25 MB por archivo en Groq y OpenAI. Los bloques de 5 min pesan unos 10 MB en WAV. Solo `whisper-1` da tiempos por palabra en OpenAI, y **se retira el 2027-02-26**; `gpt-transcribe` no los da.
- **Netlify Functions:** 60 s por llamada síncrona, 6 MB por petición o respuesta, 10 créditos por GB-hora en los planes por créditos. No se encontró un límite propio del plan gratis en esas páginas.

### Decisiones

- **Llamadas directas, sin proxy.** La clave no pasa por ningún servidor de Tijo. `llm-proxy` existe porque los requisitos la piden, pero su lista está vacía y responde 404: los propios requisitos dicen que solo reenvíe a proveedores que no admitan CORS, y hoy no hay ninguno. Si aparece uno, se agrega su fila y se apunta su cliente a `/api/llm-proxy`.
- **`fetch` y no los SDK oficiales:** son cuatro proveedores y dos llamadas por cada uno; una sola capa (`providers/llm/http.ts`) da los mismos reintentos, errores y cancelación a todos.
- **Gemini por `generateContent` y no por Interactions**, que es la que Google recomienda: Interactions guarda lo enviado por defecto. En OpenAI se manda `store: false`.
- **El modelo cita números de frase**, no tiempos. Tijo calcula los tiempos, ajusta la duración por frases enteras y descarta lo que no existe. El gancho tiene que ser literal; si no, se usa la primera frase.
- **Puntaje: 60% IA, 40% reglas** (`AI_WEIGHT`). Sin control en Ajustes: es una constante hasta que haga falta.
- **Bloques de 12 min (8 en Groq, por su límite por minuto)**, con solape del largo máximo de un clip. La segunda pasada solo se hace si hubo más de un bloque.
- **Una respuesta inválida se pide una vez más.** Si un bloque falla, se siguen los demás y se avisa que la respuesta fue parcial.
- **Si la IA falla y ya había ideas, no se reemplazan** por las de las reglas: se perdería algo que ya se pagó.
- **El deslizador de sensibilidad pregunta antes** en un proyecto con IA: cada cambio cuesta.
- **`suggestedTitle`** (opcional) guarda el título de la IA para saber si la persona lo cambió. No sube la versión del formato.
- **Costo estimado con caracteres/4:** es una aproximación; el gasto real depende también de lo que el modelo piense.
- **Las claves se guardan sin cifrar** en IndexedDB y el texto lo dice: cifrarlas con una clave que vive en el mismo navegador no protegería nada.
- **Claude Opus 5.6** es el primero de Anthropic en la lista; exige que la cuenta admita retención de datos de 30 días. Sonnet y Haiku se pueden elegir.

### Clips que arrancaban en la respuesta (2026-12-22, reporte del usuario con Gemini)

- **Con IA, `fitCandidate` suma la frase anterior** si comparte una palabra con contenido con el título y, además, el tramo arranca como respuesta ("En cuál…", "Básicamente…", "Eso es…") **o** esa frase es una pregunta y el tramo no abre con otra. La segunda condición va un poco más allá de la propuesta: sin ella, reconocer preguntas no cambiaría dónde empieza un clip de IA. No se suma si para hacerle lugar habría que recortar más de una frase del final, o dejarlo cortado.
- **Un relativo colgado ("En cual…", "El cual…", "Lo cual…", sin "¿") suma la frase anterior sin mirar el título:** la transcripción puede escribir mal el término clave y entonces no coincide ninguna palabra.
- **Vale para Gemini, Claude, OpenAI y Groq:** los cuatro pasan por `createAiIdeas`; hay una prueba por proveedor con la red simulada.
- **Sin IA no hay regla nueva:** la ventana que empieza en la pregunta ya se genera, y ahora puntúa como gancho.
- **Preguntas sin signos solo con tilde** ("por qué", "cómo", "cuál"…): sin mirar la tilde, "como te decía" o "porque" contarían. Solo en español.
- **Prompt v2:** pide empezar en la pregunta. Es una ayuda; la garantía es el código.
- **Límites:** el caso de prueba es una reconstrucción (`tests/fixtures/polling-rate.srt`), no la transcripción real, y no se probó contra ningún proveedor de verdad. Si la pregunta y la respuesta quedaron en una misma frase, no se suma; fuera del caso del relativo, tampoco si el título no repite ninguna palabra de la frase anterior.

## Fase 7B: alojamiento en Cloudflare (2026-12-22)

Decisión del usuario: Cloudflare en vez de Netlify.

### Verificado antes de depender de ello (developers.cloudflare.com, 2026-12-22)

- **Límites:** 25 MiB por archivo y 20.000 archivos por versión en el plan gratis. Las peticiones a archivos estáticos son gratis e ilimitadas.
- **El problema era real:** `cf deploy ./dist --dry-run` con el build anterior falla con "Asset too large", por el `.wasm` de ONNX Runtime (26.861.777 bytes).
- **`--dry-run` no pide credenciales** ni llama a la API.
- **`_headers`:** si dos reglas repiten una cabecera, los valores se unen con una coma (no gana la última). El plugin local ahora hace lo mismo.
- **Un archivo que no existe responde 200 con el HTML de la portada** y con las cabeceras de su ruta: en `/assets/`, caché de un año. Comprobado con el motor local.
- **ONNX Runtime 1.31:** con `env.backends.onnx.wasm.wasmBinary` no pide el `.wasm` a la red.
- **ffmpeg.wasm 0.13 (Fase 8):** los dos núcleos se pasan del límite (34,7 MB el de un hilo, 32,9 MB el multihilo). Se podrán partir igual.

### Decisiones

- **Partir en el build y unir en el navegador**, como pedía la fase. `import x from '….wasm?chunks'` da un manifiesto (orden, tamaños y SHA-256) y `loadLargeFile(x)` devuelve el archivo comprobado. Sirve para cualquier archivo, también para ffmpeg. Descartado: CDN externo, R2 y la variante `jspi`.
- **El manifiesto va dentro del JavaScript** que lo usa, no en un `.json` aparte: así no se mezcla el de una versión con los trozos de otra.
- **Los trozos terminan en `.wasm`:** Cloudflare comprime ese tipo y no comprime `octet-stream`. Con gzip, 27 MB quedan en unos 6,7 MB.
- **Cada trozo se comprueba por hash, y si falla se pide una vez más sin la caché del navegador.** Es lo que evita quedarse un año con el HTML guardado en lugar del trozo.
- **El archivo unido se guarda en su propia caché** (`tijo-large-files`), aparte de la de los modelos. Al cambiar de versión se borra la anterior. Si el navegador no deja guardar, funciona igual y se descarga cada vez.
- **Condición `onnxruntime-web-use-extern-wasm`** al resolver paquetes: sin ella, ONNX Runtime trae una referencia propia a su `.wasm` y Vite copiaría el archivo entero a `dist/`.
- **El build falla si `dist/` no cabe** (`vite-plugins/hosting-limits.ts`): vale para `check`, `deploy` y los e2e.
- **`cf deploy ./dist` con configuración propia y versiones fijas** (`cf` 1.3.0 y `@cloudflare/vite-plugin` 2.2.3). El plugin de Cloudflare va en un archivo aparte, solo para probar en local: no toca el build.
- **`npm run deploy` corre `check` antes.** Tarda un poco más, pero no se publica nada roto con el mismo comando.
- **Sin `VITE_SITE_URL` no se inventa una dirección:** se omiten el sitemap y las etiquetas sociales que exigen URL absoluta, y el build avisa.
- **`llm-proxy` eliminada** con su test: ningún proveedor la necesitaba y ninguna pantalla la llamaba.
- **El tamaño que se avisa antes de transcribir incluye el motor** (27 MB sin comprimir), para que coincida con la barra de descarga.
- **La carpeta `.cloudflare/`** (lo que genera la CLI) queda fuera de las revisiones de formato y de lint. Así no hubo que tocar `eslint.config.js` ni `.prettierignore`.

### Riesgo conocido

- El reintento sin caché cubre los trozos, no el resto del JavaScript. Si alguien abre la página justo mientras se publica, podría recibir el HTML en lugar de un `.js` y guardarlo. Es una ventana de segundos y se arregla con Ctrl+F5.

## Fase 8: clips MP4 con ffmpeg.wasm (2026-12-22)

### Verificado antes de depender de ello (2026-12-22)

- **`@ffmpeg/ffmpeg`, `@ffmpeg/core` y `@ffmpeg/core-mt` 0.13.0** (npm y notas de la versión): publicadas el 2026-12-21 por los mantenedores oficiales, con procedencia firmada. Son muy nuevas, pero cierran el cuelgue del multihilo en Chromium (#772) y suben la memoria máxima de 2 a 4 GB. Se fijan exactas.
- **Pesan 34,7 MB (un hilo) y 32,9 MB (varios)**: no entran en los 25 MiB por archivo de Cloudflare, así que van con `?chunks` (Fase 7B).
- **El motor no acepta los bytes del `.wasm`, solo una dirección.** Se le da una URL `blob:` y por eso `connect-src` suma `blob:` (no abre ningún sitio externo).
- **WORKERFS lee el video por partes** con `File.slice`: un archivo de 4,6 GB, con el clip a los 79 min, tardó 11 s.

### Decisiones

- **Un motor nuevo por clip**, que se cierra al terminar: devuelve la memoria (el multihilo reserva 1 GB) y un clip que falla no arrastra al siguiente. Abrirlo cuesta menos de 1 s.
- **Varios hilos si la página está aislada; si no carga, se cae o pasa 90 s sin dar señales, se repite con un hilo.** Si ffmpeg terminó y rechazó el video no se repite (daría igual), y una descarga dañada tampoco cambia de motor.
- **No hay límite de tamaño de archivo**, distinto de lo previsto ("si supera el límite de wasm, avisa"): como no se carga entero, el límite no aplica.
- **Calidad: x264 `veryfast`, CRF 20, AAC 160 kb/s a 48 kHz.** Es una elección por tiempo, a ojo: no comparé preajustes con una métrica de calidad.
- **Subtítulos en ASS, con una posición exacta por línea y un evento por palabra encendida.** Usan el mismo reparto de texto que la vista previa, así que cortan igual. La sombra es un borde desenfocado: parecida, no idéntica a la de CSS.
- **El encuadre va en fracciones de la imagen**: sirve con video girado de celular y con píxeles no cuadrados.
- **Los cuadros por segundo son los del ajuste de exportar**, sin tope: un video a 60 sale a 60 y tiene el doble de cuadros que codificar. Se prefirió no perder fluidez sin avisar.
- **El modo rápido copia sin recodificar** y conserva el tamaño original. No aplica encuadre, subtítulos ni gancho, y puede empezar en el cuadro clave anterior: la pantalla lo dice.
- **Se borran los metadatos del original** (`-map_metadata -1`): un video de celular puede llevar la ubicación.
- **La letra no trae emojis ni alfabetos no latinos**: esos caracteres se quitan y la pantalla avisa cuáles antes de crear. Un test compara la lista con el archivo de la fuente.
- **Los clips quedan solo en memoria** hasta descargarlos. Hay aviso al salir con clips sin bajar. El ZIP se ofrece hasta 3,5 GB (el formato que escribe fflate llega a 4).
- **En `npm run dev` se usa un hilo**: ese servidor no manda las cabeceras de aislamiento. Con `npm run preview` y publicado, varios.

## Fase 9: pulido (2026-12-22)

- **Lighthouse 13.9.1 no queda como dependencia:** es una medición puntual y trae muchos paquetes. Se corrió desde una carpeta temporal contra el motor local de Cloudflare.
- **`zod` en modo `jitless`, importado solo desde `src/core/zod.ts`.** Su prueba de `new Function` la bloqueaba la CSP y Chrome la registraba como infracción en cada página de la app. Se descartó permitir `unsafe-eval`.
- **`main` ocupa al menos la pantalla:** el pie bajaba de golpe al cargar (salto de diseño de 0,13 en `/app`).
- **Al entrar directo a una página se muestran el encabezado y "Cargando…"** en vez de una pantalla vacía mientras baja su código.
- **El desplazamiento se recuerda por dirección en las cargas completas.** React Router usa la misma clave para todas, y la página nueva heredaba la posición de la anterior.
- **El motor de transcripción de OpenAI se oculta solo el 2027-02-26**, día en que retiran `whisper-1` (verificado en su documentación el 2026-12-22: su reemplazo no da tiempos por palabra). Quien lo tenía elegido pasa a Whisper local. Se descartó quitarlo ya: todavía funciona.
- **La landing ya no promete FCPXML para Final Cut** (nunca se hizo): dice lo que hay, lista de cortes CSV y subtítulos SRT.
- **"Elige tu video" en lugar de "Sube tu video":** nada se sube, y era justo la duda que hay que evitar. `brand/BRAND.md` conserva la frase vieja como ejemplo de tono.
- **"Seguir al rostro" y alinear un texto sin tiempos quedan para después de la beta.** Los había pasado a esta fase, pero son funciones nuevas (otro modelo que descargar, y un encuadre que cambie con el tiempo), no pulido. La interfaz no los promete. Para un texto sin tiempos ya existe la salida de transcribir el video.
- **SEO 66 en `/app/*` es a propósito:** `robots.txt` no deja indexar la herramienta.

## Sin planes ni "próximamente" (2026-12-22)

Decisión del usuario: no va a haber planes de pago, así que se quitó la página de planes. También se quitó todo lo anunciado como "próximamente".

- **Los límites siguen** (20 proyectos, 120 minutos, 100 ideas) en `src/plans/limits.ts`; se dicen en la portada y en las preguntas frecuentes.
- **Redes:** solo Instagram (`VITE_INSTAGRAM_URL`). Sin dirección, el pie no muestra redes.
- **FCPXML:** se quitó la casilla deshabilitada de Exportar.

## Selector de idioma: es, en, fr y pt (2026-12-22)

- El botón "English"/"Español" del encabezado pasa a ser una lista nativa que dice "Idioma" (traducido) y marca el actual.
- Cuatro idiomas de interfaz: español (base), inglés, francés y portugués de Brasil. Los diccionarios van en el paquete principal (unos 168 KB gzip, dentro del presupuesto de 250); con más idiomas conviene cargarlos por separado.
- Las traducciones a francés y portugués no las revisó una persona nativa.
- El análisis de ideas sin IA sigue reconociendo solo contenido en español e inglés: el idioma de la interfaz no lo cambia.
