# Progreso de Tijo

Última actualización: 2026-12-20

## Resumen

| Fase | Estado |
|---|---|
| 1. Base, marca y páginas estáticas | **Hecha y verificada** (`npm run check` en verde; 108 pruebas unitarias + 85 e2e, estables en corridas repetidas) |
| 2. Datos y proyectos | **Hecha y verificada** (`npm run check` en verde; 211 unitarias + 123 e2e, 2 corridas completas seguidas sin fallos) |
| 3. Transcripción y segmentación (sin IA) | Pendiente |
| 4. Audio y Whisper local | Pendiente |
| 5. Editor de clip | Pendiente |
| 6. Exportación | Pendiente |
| 7. IA opcional | Pendiente |
| 8. Render de clips MP4 | Pendiente |
| 9. Pulido y despliegue | Pendiente |

## Fase 1: qué está hecho

- Proyecto Vite 8 + React 19 + TypeScript estricto (`app/`), React Router 8 en modo datos, Zustand.
- Marca desde `brand/` sin tocar colores, tipografía ni logo: tokens, Fascinate en woff2, DM Sans y JetBrains Mono variables y autoalojadas, logos SVG sin el bloque de metadatos, favicon (SVG, ICO, PNG), `apple-touch-icon`, iconos 192/512, imagen social 1200×630, `manifest.webmanifest`.
- Tema oscuro por defecto y claro opcional (botón en el encabezado, recordado entre visitas, sin parpadeo). Idiomas es/en con claves tipadas; cambiar de idioma actualiza `<html lang>`.
- Páginas: landing completa (hero con ilustración del producto, cómo funciona, qué exporta, privacidad, beta gratuita, preguntas frecuentes, cierre y pie), planes (lee `src/plans/`), ayuda, diagnóstico del navegador, 404, pantalla de error y una pantalla provisional para `/app/*`.
- `src/plans/` (beta activa, `getLimits()` siempre devuelve la beta) con pruebas. Sin cobros ni cuentas.
- `netlify.toml` (build, redirección SPA, funciones) y `public/_headers` (CSP estricta, cabeceras de seguridad y caché), validados con los analizadores oficiales de Netlify.
- `npm run check` = tipos + ESLint + Prettier + pruebas unitarias + build.

## Qué verifiqué y cómo (2026-12-20)

| Comprobación | Resultado |
|---|---|
| Tipos (`tsc` app y node) | Sin errores |
| Pruebas unitarias (Vitest) | 108 pasan: i18n (paridad es/en, enlaces seguros), tokens idénticos a `brand/`, contraste WCAG de los pares reales en ambos temas, cabeceras/CSP, navegador, planes, tema, enlaces seguros, sitemap/robots |
| Prettier | Todo conforme |
| Build de producción | Pasa; sin avisos |
| e2e en Chrome real contra `dist/` servido con las cabeceras reales (85 en total: 29 de humo, 24 de axe, 32 capturas; 2 corridas completas seguidas sin fallos, y 8 del bloque de humo) | Navegación, tema, idioma, teclado, foco visible, menú móvil, "reducir movimiento", SEO, caché, aviso de navegador (limitado y no compatible), pantalla de error con copia de detalles, 0 errores de consola/CSP, **0 peticiones externas**, **0 cookies** |
| Accesibilidad automática (axe-core, WCAG 2.0/2.1 A y AA, con contraste) | 24 combinaciones sin violaciones: 6 rutas × 2 temas × escritorio/móvil |
| Revisión visual de capturas (escritorio 1440 y móvil 375, ambos temas) | Hecha por mí. Vi: landing completa en escritorio oscuro y en móvil oscuro (de arriba abajo), hero en claro (escritorio y móvil), planes, ayuda, diagnóstico (claro), 404 (móvil claro), menú móvil abierto (claro), aviso de Firefox (móvil), aviso de navegador no compatible (escritorio) y pantalla de error (móvil). **No abrí una por una** las demás combinaciones (p. ej. ayuda/planes en móvil, landing completa en claro escritorio); las cubren los tests de axe y de desbordamiento, no mis ojos. |
| `_headers` y redirección con los analizadores oficiales de Netlify (`@netlify/headers-parser`, `@netlify/redirect-parser`) | 0 errores; la regla SPA no es `force`, así que los archivos reales se sirven primero |

Defectos encontrados y corregidos durante la fase, y qué cubre cada uno hoy:

| # | Defecto | Cómo se encontró | Qué lo cubre |
|---|---|---|---|
| 1 | El botón de idioma mostraba "EN" pero su nombre accesible era otro (WCAG 2.5.3) | axe | axe en 24 combinaciones; ahora muestra "English"/"Español" con su `lang` |
| 2 | La hamburguesa se veía en escritorio y el botón principal en móvil (el CSS global pisaba al del módulo) | revisión visual | e2e de visibilidad por ancho (859/860 px) |
| 3 | Las líneas del menú móvil no ocupaban todo el ancho | revisión visual | e2e: ancho del enlace ≥ 330 px |
| 4 | En tema claro el hover de enlaces/botón no llegaba a 4,5:1 | cálculo de contraste | test unitario que lee el CSS |
| 5 | **La URL del sitio ignoraba `.env.local`**: og:url, og:image, sitemap y robots seguían en `tijo.netlify.app` (Vite no vuelca `.env*` a `process.env` al evaluar `vite.config.ts`). Afectaba a la Opción A de `DEPLOY.md` | revisión del asesor; reproducido con un experimento | **Solo verificación manual repetible** (build con `.env.local`, con variable de entorno y con `URL` de Netlify, comprobando og:url/sitemap) + un test unitario del plugin. No hay un test automático que construya con entorno distinto |
| 6 | La prueba de `config` fallaba si existía un `.env.local` (justo lo que pido crear en la prueba manual) | mismo experimento | `buildLinks(env)` es una función pura probada con objetos explícitos |
| 7 | Dije en la interfaz que el navegador "limita la memoria a 8 GB"; esta máquina reportó 16 GB | revisión visual de una captura | texto corregido (es solo una estimación) |
| 8 | Un navegador desconocido mostraba "desconocido" (español) en la interfaz en inglés | revisión del código | e2e en inglés con user agent desconocido |
| 9 | En `/app`, el `<h2>` del aviso de navegador salía antes del `<h1>` | revisión del asesor | e2e que fija el orden H1 → H2 |
| 10 | Dos pruebas mías eran intermitentes (carrera con React; lectura del DOM antes de cargar una ruta bajo demanda) | corridas repetidas | reescritas de forma determinista; 8 corridas seguidas sin fallos |

Hasta que se añadieron en esta revisión, **`BrowserNotice` y la pantalla de error nunca se habían renderizado en ninguna prueba** (con Chrome el aviso no aparece). Ahora tienen e2e con user agent de Firefox, un navegador simulado sin WebAssembly y un trozo de ruta que falla al cargar.

Tamaño (landing): JS principal 362,8 KB sin comprimir y **115,1 KB en gzip**; CSS 18,2 KB / 4,6 KB gzip. El objetivo (< 250 KB) se cumple **en gzip**, no sin comprimir. Las demás páginas son trozos de 0,5 a 3,7 KB cargados bajo demanda.

## Fase 2: qué está hecho

- **Datos:** tipos del dominio (`src/core/types.ts`), IndexedDB con `idb` (`src/storage/db.ts`: proyectos, transcripciones, ideas, audio, archivos enlazados y ajustes), con versionado de la base (`DB_VERSION`) y del esquema (`PROJECT_SCHEMA_VERSION`).
- **Proyectos:** crear, abrir, renombrar, duplicar (con ideas y transcripción), eliminar (borra todo lo suyo en una sola transacción, con confirmación), exportar e importar `.tijo.json` (validado con `zod`; formato documentado en `docs/FORMATO_PROYECTO.md`). Límite de la beta: 20 proyectos (en el almacenamiento, dentro de la misma transacción) y 120 min por video (en la interfaz).
- **Pantallas:** `/app` (lista con tarjetas, estado vacío, espacio usado, importar), `/app/nuevo` (arrastrar o elegir video/audio/transcripción, lectura de duración, resolución y miniatura, advertencias, opciones del proyecto), `/app/ajustes` (tema, idioma, motor de transcripción, proveedor de ideas, claves de API, duración por defecto, borrar claves, borrar todo) y `/app/p/:id` (datos del proyecto).
- **Archivo enlazado (File System Access):** si el navegador lo permite, se guarda el enlace al video para poder reabrirlo; si no, se avisa de que habrá que volver a elegirlo.
- Diálogos con el elemento nativo `<dialog>` (foco, Escape y devolución del foco los hace el navegador).

### Qué verifiqué y cómo (2026-12-20)

| Comprobación | Resultado |
|---|---|
| Pruebas unitarias | 211 pasan. La capa de IndexedDB se prueba con `fake-indexeddb`: crear/leer/ordenar, límite de 20 (también al duplicar e importar), renombrar, duplicar sin afectar al original, borrado en cascada sin tocar otros proyectos, exportar/importar (sin `handleKey`, ids nuevos, dos importaciones = dos proyectos), ajustes (normalización, borrar solo claves) y "borrar todo" |
| e2e con **un video real de prueba de 30 s** (H.264/AAC, 640×360, generado con el ffmpeg local; es sintético, no tiene derechos de autor) | Lee duración (30 s), resolución (640×360) y miniatura en Chrome; crea el proyecto; aparece en la lista y persiste tras recargar |
| e2e de acciones | Renombrar (Escape cancela y devuelve el foco), duplicar, exportar (se descarga el archivo y se lee), importar lo exportado, eliminar con confirmación, errores de importación (no es JSON, no es de Tijo, versión más nueva, dañado) |
| e2e de límites | 20 proyectos: el 21.º se rechaza al importar, duplicar y crear; un video de 130 min (generado) se avisa y no se puede crear |
| e2e de ajustes | Guardar y recordar motor/clave/duración, el navegador bloquea rangos fuera de 10–90, las claves son `type=password`, borrar claves no toca el resto, "Borrar todos los datos" vacía todo |
| axe (WCAG A/AA y buenas prácticas) en `/app`, `/app/nuevo`, `/app/ajustes` (claro y oscuro, escritorio y móvil) y, **con datos**, en la lista, el detalle, los dos diálogos abiertos, el formulario con transcripción y con video elegido | Sin violaciones |
| Revisión visual de capturas | Vi: lista con dos tarjetas (escritorio), formulario con video (escritorio), diálogo de eliminar (escritorio), aviso de 130 min (móvil), ajustes en claro (escritorio). No abrí una por una las demás combinaciones |

Tamaño: el JS de la landing sigue en **119,6 KB gzip** (`zod` e `idb` van en un trozo compartido solo para `/app`, de 102 KB sin comprimir).

### Defectos encontrados en la revisión de la Fase 2 (ya corregidos y con prueba)

| Defecto | Cómo se encontró | Qué lo cubre |
|---|---|---|
| **"Borrar todos los datos" se quedaba colgado con una segunda pestaña de Tijo abierta**; además cada futuro cambio de `DB_VERSION` se habría atascado igual | Revisión del asesor; reproducido con un test que falló antes del arreglo | e2e con dos pestañas. Ahora la conexión se cierra en `blocking`, y `deleteDB` avisa en pantalla si algo la retiene (`blocked`) |
| **La generación de los videos de muestra competía entre procesos** (varios workers escribiendo el mismo archivo; uno podía leer un MP4 a medias). No se veía porque generé las muestras a mano antes de correr | Revisión del asesor | `globalSetup` (una sola vez) + el script escribe a un nombre temporal y lo renombra. Verificado **con un arranque en frío** (borré las dos muestras y corrí toda la suite: 124 pasan) y en caliente |

**Estabilidad de los e2e:** de las corridas completas finales (124 pruebas), una tuvo **1 fallo que no pude reproducir** (no guardé su nombre) y no conozco su causa. Después pasaron 5 corridas completas seguidas y una corrida con `--repeat-each=3` (372/372). Si vuelve a aparecer, la causa más probable es una carrera de tiempos en alguna prueba; anotar el nombre de la prueba que falle.

### Lo que NO verifiqué en la Fase 2

- **El selector de archivos real y el enlace al archivo (File System Access) y arrastrar y soltar con enlace.** En un navegador automatizado no se puede manejar el selector nativo ni soltar un archivo real del escritorio; las pruebas usan el `<input type="file">` oculto. La lógica de permisos del enlace (`resolveHandle`) está probada con enlaces simulados, **no con uno real**. Va en la lista de pruebas manuales de abajo.
- Firefox y Safari, y un móvil real.
- Cuotas de IndexedDB con proyectos grandes: hoy no se guarda audio (llega en la Fase 4).
- La detección de fotogramas por segundo (fps): no se puede leer con un `<video>`; llega con ffmpeg (Fase 4/6).

### Pruebas manuales que te pido (Fase 2, en Chrome o Edge)

1. En `/app/nuevo`, pulsa **Elegir archivo** y escoge un video tuyo corto: debe leer la duración y mostrar la miniatura. Luego prueba **arrastrar** el video desde el Explorador de archivos a la zona punteada.
2. Crea el proyecto, ciérralo y reabre Chrome: el proyecto debe seguir en la lista.
3. Exporta un proyecto, bórralo e impórtalo de nuevo.
4. Prueba con un video de más de 2 horas (si tienes uno) y con un formato raro (`.avi`, `.mkv`): debe avisar sin romperse.
5. **Gestor de contraseñas de Chrome:** en Ajustes, escribe una clave de prueba en "Clave de Groq" y pulsa "Guardar cambios". Si Chrome ofrece "¿Guardar contraseña?", **avísame**: eso la sincronizaría con tu cuenta de Google y contradice el texto "solo en este navegador". Una ejecución automática no puede mostrar esa ventana, por eso no lo verifiqué. Solo lo mitigaré si ocurre.
6. Abre Tijo en dos pestañas y, en una, "Borrar todos los datos": debe terminar sin quedarse colgado (esto sí está probado con un test; es solo para que lo veas).

## Nota sobre el lint (resuelta)

`eslint.config.js` tuvo dos errores míos de configuración (un plugin declarado dos veces y un bloque de "sin reglas tipadas" que pisaba su propia opción). Un hook de protección del entorno bloquea editar ese archivo; **pedí autorización al usuario por separado para cada uno de los dos cambios** y apliqué solo esas dos líneas por shell, sin quitar ni aflojar ninguna regla. Con eso, ESLint (incluidas las reglas de hooks de React 19 y de jsx-a11y) pasa sin errores ni advertencias.

## Lo que NO verifiqué

- Firefox y Safari (solo probé Chrome 159). El aviso de "funciones limitadas" se probó **simulando** el user agent de Firefox sobre Chrome; no se abrió Tijo en un Firefox o Safari reales.
- Un lector de pantalla real (NVDA, VoiceOver). axe es una comprobación automática, no la sustituye.
- Lighthouse (queda para la Fase 9).
- Un despliegue real en Netlify. Solo validé la configuración con sus analizadores. No verifiqué que `tijo.netlify.app` esté libre.
- COOP/COEP y `crossOriginIsolated`: diferidos a las fases 4/8 (ver `DECISIONS.md`).

## Registro de `TODO(fase N)`

| Dónde | Qué falta |
|---|---|
| `src/routes.tsx`, `src/ui/pages/ProjectView.tsx` | Fase 3: `/app/p/:id` pasa a ser la pantalla de ideas (hoy solo muestra los datos del proyecto) |
| `src/ui/pages/ProjectView.tsx` | Fase 3: reabrir el video guardado con `getHandle` + `resolveHandle` (hoy el enlace se guarda pero **ninguna pantalla lo lee**); si falla, pedir que elija el archivo; estado "sin video" para proyectos solo de transcripción |
| `src/core/types.ts` | Fase 3: parsers SRT/VTT que conviertan la transcripción pegada (`raw`) en `Transcript` con tiempos |
| `src/ui/pages/NewProject.tsx` | Fase 3/4: el botón dice "Crear proyecto" (solo guarda); cuando exista el procesamiento pasará a "Analizar" |
| `src/ui/lib/media-metadata.ts` | Fase 4: detectar los fotogramas por segundo (fps) con ffmpeg/mediabunny |
| `src/ui/pages/Settings.tsx` | Fase 7: prueba de conexión de cada proveedor y revisar el texto de privacidad de las claves según la decisión sobre `llm-proxy` |
| `src/ui/pages/Diagnostics.tsx` | Fase 8: prueba real de ffmpeg.wasm |
| `public/_headers` | Fase 4: dominios de Hugging Face en `connect-src`; Fase 4/8: `'wasm-unsafe-eval'` y COOP/COEP; Fase 7: APIs de IA en `connect-src` |

## Notas del entorno

- Los commits usan la identidad local `Tijo dev <dev@tijo.invalid>` (no había identidad global de git). Cámbiala con `git config user.name "Tu nombre"` y `git config user.email "tu@correo"`; los commits ya hechos conservan la anterior.
- Hay hooks de verificación en tu entorno (plugin `ecc`) que piden "hechos" antes de crear o editar cada archivo y bloquean cambios a la configuración de lint/formato. Funcionan, pero añaden fricción; si prefieres menos, se pueden relajar en tu configuración.

## Pruebas manuales que te pido (Fase 1)

1. `cd app && npm install && npm run dev`, abre http://localhost:5173 y revisa la landing en tu navegador y en tu móvil.
2. Cambia de tema y de idioma; recarga y confirma que se recuerdan.
3. Comprueba si `tijo.netlify.app` está libre (o elige otro nombre) y pon el enlace de tu canal de YouTube en `app/.env.local` (ver `app/.env.example`).
