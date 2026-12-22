# Progreso de Tijo

Última actualización: 2026-12-22

## Resumen

| Fase | Estado |
|---|---|
| 1. Base, marca y páginas estáticas | **Hecha y verificada** (`npm run check` en verde; 108 pruebas unitarias + 85 e2e, estables en corridas repetidas) |
| 2. Datos y proyectos | **Hecha y verificada** (`npm run check` en verde; 211 unitarias + 123 e2e, 2 corridas completas seguidas sin fallos) |
| 3. Transcripción y segmentación (sin IA) | **Hecha y verificada con un guion sintético** (`npm run check` en verde; 377 unitarias + 150 e2e, 2 corridas completas seguidas sin fallos). **La calidad de las ideas con habla real no está verificada** (ver "Lo que NO verifiqué en la Fase 3") |
| 4. Audio y Whisper local | **Hecha y verificada con voz sintética y con el modelo real** (`npm run check` en verde; 536 unitarias + 164 e2e, 2 corridas completas seguidas sin fallos; otros 4 e2e con el modelo real son opcionales). **Con voz humana, con videos de una hora y en un Netlify real no está verificada** (ver "Lo que NO verifiqué en la Fase 4") |
| 5. Editor de clip | **Hecha y verificada con videos y transcripciones de prueba** (`npm run check` en verde; 593 unitarias + 186 e2e, 2 corridas completas seguidas sin fallos). **Con un video real de una persona hablando no está verificada** (ver "Lo que NO verifiqué en la Fase 5") |
| 6. Exportación | **Hecha y verificada estructuralmente** (`npm run check` en verde; 627 unitarias + 193 e2e, 2 corridas completas seguidas sin fallos; 4 opcionales del modelo real omitidas). El XML y el EDL pasan la validación y coinciden con archivos esperados calculados a mano, **pero no se abrieron en un editor real** (ver "Pruebas manuales en DaVinci Resolve") |
| 7. IA opcional | **Hecha y verificada con respuestas simuladas** (`npm run check` en verde; 701 unitarias + 199 e2e). **Con una clave real no está verificada**: hace falta que la ponga una persona (ver "Prueba con tu clave") |
| 7B. Alojamiento en Cloudflare | **Hecha y verificada en local** con el motor de Cloudflare (`npm run check` en verde; 736 unitarias + 201 e2e en `vite preview` y las mismas 201 en Cloudflare local; transcripción real con el motor unido). **No está publicada**: eso lo haces tú (ver `DEPLOY.md`) |
| 8. Render de clips MP4 | **Hecha y verificada con videos sintéticos** (`npm run check` en verde; 750 unitarias + 206 e2e, también sobre el motor local de Cloudflare). **Con un video real no está verificada** (ver "Prueba que te pido (Fase 8)") |
| 9. Pulido y despliegue | **Hecha y verificada en local** (`npm run check` en verde; 753 unitarias + 210 e2e en `vite preview` y en Cloudflare local; Lighthouse 100 en accesibilidad y buenas prácticas). **Faltan dos pasos que necesitan tu cuenta:** publicar en Cloudflare y subir el repositorio a GitHub |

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

## Fase 3: qué está hecho

- **Transcripciones:** lector propio de **SRT y VTT** (`src/core/transcript-parse.ts`) que tolera lo que traen los archivos reales: BOM, saltos de Windows, tiempos con coma o punto y horas opcionales, etiquetas y entidades, `NOTE`/`STYLE`, cues sin número, `[Música]`, subtítulos "rodantes" y solapes. Los tiempos de cada palabra son **estimados** (un SRT solo trae tiempos por cue) y la interfaz lo avisa.
- **Ideas sin IA y sin red** (`src/core/segment.ts`, `score.ts`, `ideas.ts`): oraciones → ventanas candidatas del largo pedido → puntaje por 10 criterios (gancho, densidad, cierre, cortes limpios, ritmo, pausas, muletillas, autonomía, duración y energía de audio, esta última aún sin datos) → las mejores sin solapes. Cada idea trae título, rango, duración, puntaje y **hasta 3 razones reales** ("Abre con una afirmación fuerte", "Trae cifras concretas"…) y etiquetas. Todo es determinista y está en `DEFAULT_SCORE_CONFIG`.
- **Pantalla de ideas** (`/app/p/:id`): resumen ("4 ideas encontradas en 3 min 39 s"), lista o cuadrícula, tarjeta con anillo de puntaje (la mejor idea en esmeralda), extracto con palabras clave resaltadas, **favorita, para exportar, descartar/recuperar y renombrar** (se guardan al instante), orden, filtros (activas, favoritas, para exportar, descartadas, etiqueta), búsqueda sin tildes, **sensibilidad** (rehace solo las ideas sin tocar) y **"Pedir más ideas"** (conserva todas). Análisis con progreso y botón **Cancelar**.
- **Panel del video:** reabre el video del proyecto con el archivo enlazado sin pedir permiso al cargar (pide un clic para reconectar; si no se puede, "Elegir el video"), marcadores en una línea de tiempo que llevan a cada idea, **vista previa que se detiene al final de la idea**, subtítulos de la transcripción sobre el video, y la transcripción siguiendo la reproducción (clic en una línea = ir ahí). Sin video (proyecto solo de transcripción) lo explica.
- **Importar o cambiar la transcripción** desde un proyecto (pegar o elegir archivo), con validación antes de guardar y aviso de lo que se pierde al reemplazar.
- **Atajos:** J/K siguiente/anterior, Espacio reproducir, F favorita, E para exportar, D descartar, ? ayuda.
- **Datos:** `Idea.favorite` y `Transcript.wordTimings` (opcionales, documentados en `docs/FORMATO_PROYECTO.md`), razones y etiquetas como códigos traducibles, `updateIdea`, `saveTranscript` y `storage/analysis.ts`.

### Qué verifiqué y cómo (2026-12-21)

| Comprobación | Resultado |
|---|---|
| Pruebas unitarias | **377 pasan.** Parsers contra tres archivos de prueba hechos para tener las rarezas (SRT con BOM+CRLF y 79 cues, VTT con `NOTE`/`STYLE`/etiquetas/subtítulos rodantes, SRT de 30 s) con una prueba que comprueba que **el archivo realmente trae las rarezas que dice traer**; oraciones; candidatos; **cada criterio del puntaje por separado**; ideas sobre el guion de 3 min con referencias revisadas a mano (títulos y tiempos fijados); filtros, búsqueda y extractos; acciones; proveedor (mismo resultado que la versión síncrona, progreso creciente, cancelación a mitad); almacenamiento con `fake-indexeddb` (analizar, reanalizar conservando favoritas/elegidas/descartadas/renombradas, tope del plan, **cancelar un reemplazo de transcripción sin cambiar nada**, la transacción `commitIdeas` todo-o-nada, y **4 pruebas de la carrera "la persona actúa mientras corre el análisis"** que fallan si se usa la foto vieja de las ideas: lo comprobé con una mutación); **ida y vuelta de `favorite`, `wordTimings` y los códigos `@` por un `.tijo.json`** (también comprobada con una mutación); `resolveHandle` sin interacción; VTT con ida y vuelta contra mi propio parser |
| e2e en Chrome real (26 nuevos; **150 en total**) | SRT → ideas con explicación; favorita/exportar/renombrar/descartar **persisten tras recargar**; orden, filtros, búsqueda (cada resultado resalta la coincidencia), lista/cuadrícula; "pedir más" no quita ninguna; sensibilidad conserva lo tocado; atajos (y que **no** se disparan al escribir ni con un diálogo abierto); importar un texto sin tiempos se rechaza sin tocar nada; reemplazar avisa y rehace; **cancelar un análisis de 3 h**, **cancelar un reemplazo de transcripción y comprobar que ideas, favorita y resumen siguen igual (también tras recargar)**, un cambio de sensibilidad hecho **durante** un análisis que espera su turno (falla si se pierde: mutación); el gancho aparece tras renombrar; inglés completo; **con el video de prueba de 30 s**: elegir el video, marcadores que mueven el `currentTime`, vista previa que se detiene al final (reproducida a 8×), transcripción que sigue al video y lo mueve al tocar una línea, pista de subtítulos con 8 cues, Espacio reproduce/pausa; sin video |
| Estabilidad | 2 corridas completas seguidas (150/150) y la de ideas con `--repeat-each=3` (78/78) |
| axe (WCAG A/AA + buenas prácticas) | Lista y cuadrícula × claro/oscuro × escritorio/móvil, con una idea activa, una favorita y una en exportación; los tres diálogos abiertos (atajos, importar con error, renombrar); el estado "sin ideas". Sin violaciones |
| Revisión visual | Vi capturas de: escritorio oscuro, escritorio claro, cuadrícula, móvil oscuro (de arriba abajo), con el video real de 30 s con subtítulos y marcadores, y el diálogo de importar con error. Corregí dos cosas: el buscador quedaba solo a un tercio del ancho y el formulario del diálogo no tenía separación |
| Rendimiento (medido) | ~0,8 s por hora de transcripción (2 h → 1,6 s) en esta máquina, puntuado por tandas de 25 ms para no congelar la pantalla |

### Defectos encontrados durante la fase (todos corregidos, con prueba)

| Defecto | Cómo se encontró | Qué lo cubre |
|---|---|---|
| Subtítulos rodantes con cues que se tocan sin solaparse (como YouTube) dejaban el texto duplicado | prueba unitaria | prueba de dos líneas rodantes + fixture VTT |
| **Mis archivos de prueba no tenían las rarezas que declaraban** (la entidad `&amp;` no se insertaba y el milisegundo de un dígito no se escribía) | una prueba que comprueba que el archivo trae lo que dice | esa prueba |
| "siempre/nunca" puntuaban como gancho; "un/una" contaban como cifra; una última frase corta inflaba un clip de 59 s que terminaba en el arranque del tema siguiente; las razones genéricas desplazaban a las útiles | **revisión a mano de las ideas** y pruebas por criterio | referencias fijadas en `ideas.test.ts` y una prueba de orden de razones |
| **Renombrar una idea no la contaba como "tocada"**: mover la sensibilidad habría borrado el nombre puesto por la persona | al escribir la prueba de conservación | `isUntouched` + prueba de reanálisis (y e2e) |
| `highlightParts` con un token vacío marcaba todas las palabras | prueba unitaria | esa prueba |
| El panel del video no existía hasta tener transcripción: **imposible reconectar o elegir el video** | e2e | e2e del flujo video → transcripción |
| Saltaba de `h1` a `h3`, y la transcripción con scroll no se podía enfocar con el teclado | axe | axe en 4 combinaciones + diálogos |
| La búsqueda devolvía ideas sin enseñar **por qué** coincidían (el extracto era el principio del clip) | e2e | extracto centrado en la coincidencia + pruebas |
| Puntuar de un tirón congelaría la pantalla con un video largo y Cancelar no respondería | medición (0,8 s/h) | puntaje por tandas + prueba de cancelación a mitad |
| **Carrera:** si la persona marcaba una favorita o renombraba una idea **mientras corría** un reanálisis, el final del análisis la **borraba** (o la pisaba con una copia vieja). Con 2 h dura ~1,6 s y el control tiene 450 ms de espera: era fácil de provocar | revisión del asesor (mis pruebas no cruzaban las dos cosas) | transacción `commitIdeas` que relee la base; 4 pruebas que fallan con la mutación |
| **Mensaje falso al cancelar un reemplazo de transcripción:** decía "tus ideas anteriores siguen como estaban" pero ya se habían borrado antes de analizar | revisión del asesor | el análisis ya no escribe nada hasta terminar; prueba unitaria y e2e que comparan antes y después |
| Un cambio de sensibilidad durante un análisis se descartaba en silencio y el control quedaba en un nivel que no correspondía a las ideas | revisión del asesor | el cambio espera su turno; e2e (falla con la mutación) |
| La tarjeta no mostraba el **gancho**, que los requisitos piden; lo había quitado por repetir el título | revisión del asesor (ni axe ni los e2e lo habrían notado) | se muestra cuando difiere del título; e2e |
| Ninguna prueba comprobaba que `favorite`, `wordTimings` y los códigos `@` sobrevivieran a exportar e importar (zod ignora lo que no conoce) | revisión del asesor | prueba de ida y vuelta por el JSON (también con mutación) |

### Lo que NO verifiqué en la Fase 3

- **La calidad de las ideas con habla real.** Los pesos se afinaron con **un guion sintético en español que escribí yo** y uno corto en inglés. Es la limitación más importante: con tus transcripciones reales quizá haya que retocar `DEFAULT_SCORE_CONFIG`. La revisión a mano la hice solo sobre ese guion.
- **SRT/VTT reales de herramientas distintas** (YouTube, Premiere, Whisper, subtituladores…): mis archivos de prueba son mi aproximación a sus rarezas, no archivos reales.
- **La reconexión real del video con File System Access.** En un navegador automatizado no se puede dar ni negar el permiso: la lógica (`resolveHandle` sin interacción) está probada con enlaces simulados y el e2e cubre solo el camino "este navegador no guarda la ubicación → elegir el video". **Los estados "Reconectar", "permiso denegado" y "archivo movido" no se han visto en un navegador.**
- **Dos pestañas reales** a la vez: la concurrencia se probó con escrituras que se cruzan con el análisis dentro de una misma conexión, no con dos pestañas de verdad.
- Firefox y Safari (en especial las pistas de subtítulos desde una URL `blob:`), un móvil real, un lector de pantalla real y teclados en los que `?` no sea Mayús+`/`.
- Videos largos de verdad (el rendimiento se midió con el guion repetido, no con un video de 2 h real).

### Pruebas manuales que te pido (Fase 3, en Chrome o Edge)

1. **La más importante:** crea un proyecto con la transcripción de **un video tuyo real** (un SRT que hayas exportado o descargado) y mira si las 5 o 6 primeras ideas te parecen razonables: ¿empiezan y terminan donde cortarías? ¿Las razones son ciertas? Anota las que te parezcan malas y por qué; con eso se afinan los pesos.
2. Crea un proyecto con el **video** de esa transcripción (botón "Elegir archivo", que sí recuerda la ubicación en Chrome/Edge), añade la transcripción, **cierra la pestaña, ábrela de nuevo**: debería decir "Reconectar el video"; pulsa y concede el permiso. Prueba también moviendo el archivo de carpeta ("No encontramos el archivo…").
3. Pulsa **Previsualizar** en varias ideas: ¿el video empieza donde dice y se detiene al final?
4. Prueba los atajos (J, K, F, E, D, Espacio, ?) y, en el móvil o con la ventana angosta, que el video quede arriba.
5. Si tienes un SRT de YouTube con subtítulos automáticos, impórtalo: no debería salir texto repetido.

## Fase 4: qué está hecho

- **Lectura del audio por bloques** (`src/audio/`, `src/workers/audio.worker.ts`): mediabunny + WebCodecs sobre `File.slice` (nunca el archivo entero en memoria), mezcla a mono, remuestreo propio a 16 kHz, bloques de 5 min con 2 s de solape, y la **energía del audio** (RMS cada 0,1 s) que ahora entra al puntaje de las ideas. También mide los fotogramas por segundo del video.
- **Whisper local en un worker** (`src/workers/whisper.worker.ts`, `src/providers/transcription/`): transformers.js 4.3.2 con `whisper-tiny/base_timestamped` (tiempos **por palabra**), ONNX Runtime servido desde tu propio sitio (sin CDN), progreso real por ventana de 30 s, cancelación, **detección de idioma con el propio modelo** y corrección del retraso de los tiempos. Por defecto `base` y CPU con 4 hilos.
- **Cabeceras**: COOP `same-origin` + COEP `require-corp` (activan `SharedArrayBuffer` y los hilos), CSP con `'wasm-unsafe-eval'` y solo Hugging Face como origen externo para conectarse.
- **Pantalla `/app/p/:id/procesando`**: las 6 etapas con avance real, progreso total, tamaño y descarga del modelo, tiempo transcurrido y **estimación del tiempo que falta medida** (no inventada), **Pausar y continuar después**, **Cancelar** (con confirmación; descarta) y **Reanudar** (también tras recargar o cerrar la pestaña). Errores explicados en palabras simples, con "Reintentar" y "Copiar detalles técnicos".
- **Guardado por bloques con reanudación** (IndexedDB v2, con migración desde la v1): cada bloque de audio y cada bloque transcrito se guarda al terminarlo; reanudar continúa sin repetir nada y solo mezcla lo compatible. Las ideas siguen confirmándose de una sola vez.
- **Nuevo proyecto**: "Analizar" (con un video o audio) abre el procesamiento y empieza solo; "Crear sin transcribir" conserva el camino de traer tu propio SRT/VTT. La pantalla de ideas ofrece "Transcribir con Whisper" o "Reanudar la transcripción".
- **Diagnóstico**: ahora dice con pruebas reales si el aislamiento está activo, si el navegador decodifica AAC, con cuántos hilos transcribirá y qué modelos ya están guardados (además de WebGPU y SharedArrayBuffer).
- Eslogan **"Creemos juntos"** (commit aparte).

### Qué verifiqué y cómo (2026-12-21)

| Comprobación | Resultado |
|---|---|
| `npm run check` | Verde. **536 pruebas unitarias** (37 archivos); el paquete de la landing pesa 126,5 KB gzip (presupuesto 250). Los workers y el `.wasm` salen aparte (audio.worker 392 KB, whisper.worker 551 KB, wasm 26,9 MB) y solo se cargan al procesar |
| Pruebas unitarias nuevas (159) | Remuestreo contra tonos (frecuencia y volumen conservados; 12 kHz atenuado > 40 dB), PCM, bloques, energía (percentil, empates, curva plana), ventanas de Whisper, mapeo de palabras con corrección, fusión de bloques (dedupe en el corte, limpieza, frases), IndexedDB v2 incluida la **migración desde una base v1 reconstruida**, la guardia que solo acepta el bloque que toca, y el **orquestador con dobles**: de punta a punta, reanudar tras un fallo, cancelar a mitad de bloque, archivo equivocado, motor distinto, detección de idioma (una vez, no al reanudar, con respaldo), etapas en orden. La lectura de audio se prueba con **WAV reales** (44,1 y 48 kHz, estéreo, bloques con margen, cancelación) |
| Mutaciones | 7 sobre el orquestador y el esquema. Dos pasaban desapercibidas con mis primeras pruebas (la comprobación de la duración al reutilizar el audio, y guardar todas las palabras del bloque en vez del núcleo): cerré ambos huecos y ahora fallan. Quitar la detección de idioma, que "sin archivo" siempre pida archivo, que la votación elija mal un empate, y que el esquema de `.tijo.json` descarte `provider` hacen fallar sus pruebas. (Mi primera prueba de ida y vuelta importaba el JSON crudo en vez del validado por zod, así que la mutación del esquema no la detectaba: la corregí) |
| e2e en Chrome real | **164 pasan** (14 de procesamiento nuevos; antes eran 150), en **dos corridas completas seguidas sin fallos**; las cuatro pruebas con el modelo real se omiten salvo con `TIJO_E2E_WHISPER`. Procesan **audio real con WebCodecs** y el resto de la aplicación real, con un worker de Whisper **falso** inyectado interceptando la petición del script (la aplicación no tiene "modo de prueba"). Cubren: de punta a punta (11 min = 3 bloques), las seis etapas y la descarga del modelo, **pausar y reanudar sin repetir**, cancelar (con arrepentimiento y descarte), salir de la pantalla, **recargar y reanudar con archivo equivocado y luego el correcto**, motor remoto no disponible → "Usar Whisper local", video **sin audio**, archivo roto, "Crear sin transcribir", aislamiento (`crossOriginIsolated`) y 0 errores de CSP, móvil sin desbordamiento, y axe (trabajando, en reposo, con error y en tema claro) |
| **Prueba con el modelo REAL, en la aplicación real** (opcional, `TIJO_E2E_WHISPER=1`) | **60 s** de voz sintética en español con "Autodetectar": 152 de 152 palabras, **11,8 % erróneas**, inicio de palabra con error mediano **+0,010 s** y p90 **0,115 s**. **5 min** (2 bloques): 816 de 819 palabras, **6,2 % erróneas**, mediana **−0,005 s**, p90 **0,105 s**; todo el proceso (descarga del modelo, detección, audio, transcripción) en **2 min**. **El idioma lo decide el modelo, no el respaldo:** audio en español con la interfaz en inglés → `es`, y audio en **inglés** (voz Zira) con la interfaz en español → `en` (5,1 % erróneas; mediana +0,020 s, p90 0,16 s, una voz y un idioma que no se usaron para calibrar). En todos, **0 errores de CSP/CORS/COEP** con los workers, ONNX Runtime y el modelo cargando de verdad |
| Mediciones comparativas (voz sintética, esta máquina) | Ver `DECISIONS.md`: `base` en CPU 1,9× tiempo real y ~10 % de error; `tiny` en CPU 3,3× pero 20–26 % de error; **la GPU fue 4,9 veces más lenta** que la CPU con tiempos por palabra; sin aislamiento (1 hilo) 1,3× |
| Revisión visual en Chrome real | Vi capturas de: nuevo proyecto con el aviso del modelo, descargando el modelo, transcribiendo (con tiempo restante), móvil, reposo con trabajo guardado, error en tema claro, pantalla de ideas ofreciendo reanudar, y el diagnóstico. Corrijo: el aviso de error tenía el título, el texto y el botón pegados |

### Defectos encontrados durante la fase (todos corregidos, con prueba)

| Defecto | Cómo se encontró | Qué lo cubre |
|---|---|---|
| **Sin idioma, transformers.js fuerza inglés** (no detecta): con voz en español el texto salía como galimatías, **99 % de palabras erróneas**. El modo "Autodetectar" es el predeterminado | **La prueba con el modelo real**; mis pruebas con dobles no podían verlo | Detección con el propio modelo + respaldo al idioma de la interfaz; pruebas del orquestador y la prueba real (exige `es`) |
| Los tiempos por palabra de Whisper llegan **0,17 s (base) a 0,33 s (tiny) tarde**: cortar en `word.start` se comía el comienzo de la palabra | Voz sintética con el inicio real de cada palabra, **verificado contra el propio audio** (el inicio de SAPI coincide con el real con 0,005 s) | Corrección por modelo; la prueba real exige error mediano < 0,1 s |
| El pipeline no permite saber el avance (decodifica varias veces por ventana) | Conté 6 eventos para 3 ventanas | Ventanas de 30 s propias, una llamada por ventana |
| La GPU era 4,9× más lenta que la CPU; `tiny` en CPU se equivoca 20–26 % | Mediciones reales (60 s y 5 min) | CPU y `base` por defecto |
| **Mi prueba con el modelo real no distinguía una detección de idioma correcta de una rota** (con audio e interfaz en español, el respaldo da el mismo `es`) | Revisión del asesor | Dos pruebas que cruzan idioma de audio e interfaz (español/inglés), con una muestra nueva en inglés |
| La transcripción de Whisper no tenía prueba de ida y vuelta por `.tijo.json` (forma nueva: sin `raw`, otro proveedor) | Revisión del asesor | Prueba que pasa por zod, con mutación |
| Una muestra única de idioma se dejaba engañar por una intro con música; y reanudar con el audio ya extraído **volvía a pedir el archivo** | Revisión del asesor | Votación con varias muestras, idioma visible en pantalla, y `processProject(id, null, …)` |
| Un `vite preview` huérfano servía la CSP vieja (lee `_headers` solo al arrancar) | Vi el proceso antes de probar COOP/COEP | Lo detuve por su PID; anotado |
| El `state: {autostart}` del historial **sobrevive a una recarga**: al recargar y elegir otro archivo arrancaba solo con el equivocado | e2e | Solo arranca solo si el archivo llegó en memoria desde "Nuevo proyecto" |
| El archivo enlazado se resuelve después y podía **pisar** el que la persona acababa de elegir | Razonando el flujo antes de escribir la prueba | El archivo elegido vive en el estado de la pantalla |
| La línea "Transcribiendo con la CPU (4 hilos)" desaparecía al llegar el siguiente aviso de progreso | e2e | Se recuerda aparte |
| Empates en el percentil de energía: un clip silencioso salía en el percentil 59 | Prueba unitaria | Rango medio de los empates |
| Mis pruebas no cubrían dos mutaciones del orquestador | Mutaciones | Pruebas añadidas |
| El worker **falso** no conocía el mensaje de detección de idioma y la pantalla terminaba en "Algo salió mal" | Una captura de pantalla que no salía | Actualicé el doble y repetí todo |
| Las pruebas antiguas que creaban proyectos con video ya no tenían su botón | La suite completa | "Crear sin transcribir" (que además conserva el camino de traer tu SRT/VTT) |

### Lo que NO verifiqué en la Fase 4

- **Las velocidades que dice la interfaz** ("más o menos la mitad de lo que dura el video" en un equipo potente) salen de **un** escritorio de 12 hilos. Un portátil de 4 núcleos usará 2 hilos y tardará bastante más; no lo medí.

- **Voz humana real.** Todo lo medido es voz sintética de Windows (Sabina, Helena y Zira) (más limpia que una persona, un micrófono y una habitación): es una cota **optimista**. La corrección del retraso (0,17 s con `base`) está calibrada con **una sola fuente**; con tu voz puede sobrar o faltar algo.
- **Videos largos de verdad.** Medí 5 min de voz. Para una hora, la velocidad medida (~2× tiempo real en esta máquina) da ~30 min, pero **no corrí una hora entera**. Tampoco el uso de memoria y de almacenamiento (el audio de 2 h son ~230 MB en IndexedDB).
- **El despliegue en Netlify.** El `.wasm` de ONNX Runtime pesa 27 MB y Netlify solo *recomienda* ≤ 10 MB por archivo (no hay tope documentado): **no sé si lo acepta**. Mira `DEPLOY.md`.
- **Firefox y Safari** (WebCodecs/AAC, `SharedArrayBuffer`, workers de módulo y COEP): solo probé Chrome 159.
- **Contenedores y códecs distintos de MP4/AAC.** MOV, MKV, WebM, MP3, M4A y FLAC los soporta mediabunny, pero probé en el navegador solo MP4/AAC (y WAV en Node). Un códec que Chrome no decodifique (AC-3, DTS) está cubierto por el mensaje de error y su prueba con dobles, no con un archivo real.
- **Idiomas distintos del español y el inglés.** El código es el mismo, pero solo comprobé con el modelo real español e inglés (voz sintética).
- **Cortar la red o cancelar durante la descarga del modelo**, la **GPU en otros equipos**, el **Wake Lock** (que la pantalla no se apague) y **cerrar la pestaña de verdad** a mitad (recargar sí lo probé).
- Un lector de pantalla real, un móvil real, y la reconexión real del video (File System Access), igual que en las fases anteriores.

### Pruebas manuales que te pido (Fase 4, en Chrome o Edge)

1. **La más importante:** crea un proyecto con **un video tuyo, con tu voz, de 5 a 10 minutos**, y pulsa "Analizar". Fíjate también en la línea "Idioma del audio": si el video empieza con música fuerte, ¿lo detectó bien? ¿Las palabras están bien? ¿Los cortes de las ideas empiezan donde la persona empieza a hablar (sin comerse el inicio)? Dime cuántos errores ves y, si los inicios te parecen adelantados o atrasados, cuánto: ajusto `timeShiftSeconds` en `providers/transcription/models.ts`.
2. A mitad de una transcripción **cierra la pestaña** y vuelve a abrir Tijo: el proyecto debería ofrecer "Reanudar la transcripción" y seguir sin repetir. Si el audio ya estaba extraído, **no** debería pedirte el video otra vez.
3. Prueba con un **video de una hora**: ¿cuánto tarda de verdad? ¿La pantalla se mantiene fluida? Dime el tiempo y el procesador.
4. Prueba un **MOV, MKV o WebM** tuyo: ¿se lee el audio?
5. **Publica** (`DEPLOY.md`) y mira: en `/ayuda/diagnostico`, ¿dice "Sí" el aislamiento entre orígenes?
6. Si usas Firefox o Safari, abre `/ayuda/diagnostico` y cuéntame qué dice.
7. Para repetir las mediciones con el modelo real: `node scripts/make-speech-sample.mjs` y luego `set TIJO_E2E_WHISPER=long` + `npm run test:e2e -- tests/e2e/whisper.spec.ts` (dentro de `app/`).

## Fase 5: qué está hecho

- **Editor** en `/app/p/:id/idea/:ideaId`, desde "Editar" en cada tarjeta. Vista previa en 9:16, 1:1 o 4:5 con subtítulos y gancho; recorte por palabras (ratón o teclado), por los bordes de la línea de tiempo o en tiempo exacto; onda del audio con acercar y alejar.
- **Encuadre:** arrastrando la imagen o con el control, centrar, o ver todo el video con fondo desenfocado.
- **Subtítulos:** limpio, palabra resaltada o karaoke; tamaño, altura, líneas y texto corregible. **Gancho** opcional, apagado por defecto.
- Guardar, deshacer y rehacer, atajos, aviso de cambios sin guardar (tres opciones), agregar a exportación, volver al original, **duplicar** (también desde la tarjeta) y **dividir en dos**.

### Qué verifiqué en la Fase 5 (2026-12-21)

| Comprobación | Resultado |
|---|---|
| Pruebas unitarias | 593 pasan: recorte, ajuste a palabras, encuadre, subtítulos y correcciones, historial, onda en el corte de dos bloques, duplicar y dividir sin perder palabras, exportar e importar ediciones |
| e2e en Chrome real | 186 pasan (22 del editor); 4 omitidas, las opcionales con el modelo real de Whisper. Caminos: solo transcripción, video elegido a mano y audio ya extraído |
| El criterio de la fase | Se recorta una idea, se guarda, se recarga la página, el recorte sigue ahí y sale en el `.tijo.json` exportado |
| Accesibilidad (axe) | Editor sin violaciones en escritorio y móvil, oscuro y claro; también atajos, diálogo de salida y tarjetas (en oscuro) |
| Transcripción de unas 2 h (el guion de prueba repetido), sin video | Abre en 0,15 s, recortar tarda 17 ms, sin tareas largas en 4 s de reproducción. Una sola medición, con una prueba temporal que no quedó en el repositorio |
| Revisión visual | Miré el editor completo en oscuro (escritorio y móvil) y claro (escritorio), karaoke, limpio y palabra resaltada, ver todo el video, 1:1, atajos, diálogo de salida (móvil) y tarjeta. **No miré** el claro en móvil, 4:5 ni la interfaz en inglés |

Defectos encontrados y corregidos: las ideas ajustadas se ordenaban por el tramo viejo; dos controles ocupaban un alto enorme; "Ctrl+Shift+Z" se montaba sobre su descripción; el botón "Descartar" salía con el gris del navegador (venía de la Fase 3); al pasar de las ideas al editor había que elegir el video otra vez.

### Lo que NO verifiqué en la Fase 5

- **Un video real de una persona hablando**: si los cortes suenan bien depende de los tiempos de palabra de Whisper con voz humana, que tampoco están verificados.
- El sonido: comprobé que el video se detiene al final del clip, no lo escuché.
- La onda leída del archivo en un video de una hora o más, ni la pantalla táctil de un móvil real.
- Firefox y Safari.

**Mejora pendiente para la Fase 6:** a veces un subtítulo queda con una sola palabra ("audio.", "canal.") porque la frase no cabe por poco. Conviene repartir mejor las líneas al hacer el SRT.

### Pruebas manuales que te pido (Fase 5)

1. Abre un proyecto con **un video tuyo**, entra en "Editar" y recorta por palabras. **¿El corte empieza y termina limpio, sin comerse sílabas?**
2. Arrastra la imagen para encuadrar a la persona y prueba los tres estilos de subtítulos. ¿Cuál prefieres como predeterminado?
3. Corrige un subtítulo, guarda, recarga y confirma que sigue ahí.
4. Pruébalo en tu **celular**: ¿puedes elegir palabras y mover los bordes con el dedo?

## Fase 6: qué está hecho

- Pantalla **Exportar** (`/app/p/:id/exportar`, botón "Exportar (n)" en las ideas): cola de los clips elegidos con la duración total, ordenable arrastrando o con botones de subir y bajar (el orden se guarda), y quitar de la cola.
- Formatos: **XML de Final Cut 7** (XMEML v4, para Premiere y DaVinci), **EDL CMX 3600**, **SRT** y **WebVTT** por clip (más un SRT de toda la secuencia), **`.tijo.json`** y **`.csv`**. Descarga de cada archivo suelto o todo en un **ZIP** con un `LEEME.txt`.
- Ajustes que se recuerdan por proyecto: cuadros por segundo (el detectado, o un selector con aviso si no se detectó o no es estándar), resolución (1080 o 720 de ancho), una secuencia o una por clip, plantilla de nombres `{proyecto}_{n}_{titulo}` y márgenes extra (handles).
- Guía corta por editor (Premiere, DaVinci, Final Cut, CapCut) con cómo reconectar el video, y los avisos honestos: Final Cut actual no importa este XML, CapCut no importa XML ni EDL, y los subtítulos animados, el gancho y el fondo desenfocado no viajan.
- MP4 (Fase 8) y FCPXML se muestran como "Próximamente". **FCPXML no se hizo** (era opcional).
- `npm run validate:xml [archivos]`: valida que el XML esté bien formado, que los cuadros sean enteros, que `end − start = out − in`, que no haya solapes, que los enlaces y los archivos referidos existan y que la duración cuadre.
- Timecode (`core/timecode.ts`): 23,976 a 60, NTSC como fracción exacta, siempre non-drop. Detalles y razones en `DECISIONS.md` (Fase 6).

### Qué verifiqué y cómo (2026-12-21)

| Comprobación | Resultado |
|---|---|
| Pruebas unitarias | 627 pasan. Timecode en todas las tasas: bordes 0 s, 59,999 s y 1 h (en 29,97 una hora real = `00:59:56:12`, calculado a mano), ida y vuelta, redondeo sin error de coma flotante, reconocer 29,96 como 29,97 y rechazar 27,3 |
| Archivos esperados (`tests/fixtures/export/`) | **EDL y SRT escritos a mano** antes de que el código los generara, y el XML revisado número por número (entradas 250/638 y 1505/1875, posiciones 0/388/758 a 25 fps, escala 177,778). Los tres coinciden byte a byte |
| Validador de XML | Pasa en los archivos esperados, en secuencias por clip a 29,97 con handles y en proyectos de solo audio. **Detecta** a propósito: `end` cambiado, un cuadro con decimales, un solape, un enlace roto, una duración que no cuadra, un archivo no definido y XML mal formado |
| e2e en Chrome real | Un video de prueba procesado (25 fps, 640×360): la tasa se detecta sola, sin aviso, y el XML descargado pasa la validación con el tamaño del video y la escala del encuadre (533,333 %, calculada a mano). La prueba de humo: landing → `/app` → importar un SRT → ideas heurísticas → **exportar un EDL** y leerlo. Otra: reordenar, recargar y ver que el orden y los ajustes siguen; bajar el ZIP, abrirlo y **validar el XML descargado**; quitar un clip de la cola |
| Accesibilidad (axe) | Pantalla de exportación sin violaciones en oscuro y claro, escritorio y móvil |
| Revisión visual | Miré la pantalla en escritorio oscuro y móvil claro. Encontré y corregí: el ícono de descarga desaparecía con nombres largos, y en proyectos de solo transcripción la guía decía "elige el original (transcript.srt)" |

Defecto encontrado por una prueba: guardar el orden de la cola con un id ajeno dejaba escrito lo anterior (lanzar dentro de una transacción de IndexedDB no la cancela). Ahora valida todo antes de escribir.

### Lo que NO verifiqué en la Fase 6

- **Abrir el XML o el EDL en Premiere, DaVinci Resolve o cualquier editor real.** Formato "validado estructuralmente, pendiente de prueba en editor real".
- **El encuadre en el XML** (filtro Basic Motion): Apple no documenta las unidades de "center". Es un mejor esfuerzo y está avisado en la interfaz.
- Exportar un proyecto con video real a 29,97 o con tasa variable de celular. Lo probado: un video sintético de 25 fps procesado en el navegador (la tasa se detecta sola y el XML lleva 640×360 y la escala calculada a mano) y proyectos de solo transcripción. Las demás tasas, solo en pruebas unitarias.
- Excel abriendo el `.csv` (separador `;` y BOM): elegido por documentación conocida, no probado.
- Firefox y Safari.

**Sigue pendiente de la Fase 5:** a veces un subtítulo queda con una sola palabra porque la frase no cabe por poco. No lo cambié: el reparto de subtítulos es el mismo del editor, y tocarlo cambia también la vista previa.

### Pruebas manuales en DaVinci Resolve (te las pido)

Usa un proyecto con **un video tuyo** (no una transcripción sola), elige 2 o 3 ideas y en Exportar baja el `.zip`.

1. En Resolve: **Archivo > Importar línea de tiempo**, elige `linea-de-tiempo/<proyecto>.xml`. ¿Se abre sin error? Si pide los medios, reconecta tu video.
2. ¿La secuencia es **vertical 1080×1920** y a los mismos cuadros por segundo que tu video?
3. ¿Cada clip **empieza y termina** donde lo dejaste en Tijo? Compara con los tiempos del `.csv`.
4. ¿El audio y el video de cada clip están **enlazados** (se mueven juntos)? ¿El audio suena por **los dos canales** (izquierdo y derecho)?
5. **Encuadre:** ¿la persona sale encuadrada como en el editor de Tijo, o corrida o con otro zoom? (Es lo menos seguro: cuéntame qué ves.)
6. Repite con el `.edl` (Archivo > Importar línea de tiempo): ¿mismos cortes?
7. Importa un `.srt` de `subtitulos/` sobre su clip: ¿coincide con lo que se dice?
8. Si tu cámara graba con un timecode de inicio que no es 00:00:00:00, ¿los cortes quedan corridos? (Tijo supone que empieza en cero.)

Si usas Premiere en vez de Resolve: **Archivo > Importar** el `.xml` y las mismas preguntas.

## Fase 7: qué está hecho

- **Ideas con IA** con clave propia: Anthropic, OpenAI, Google Gemini y Groq. Se envía solo texto, por bloques; una segunda pasada compara y quita repetidas. El modelo cita números de frase y **Tijo calcula los tiempos**; todo se valida.
- **Costo a la vista antes de enviar**, con confirmación si es alto (US$ 0,10 o 60.000 tokens) y siempre que se rehacen ideas.
- **Si la IA falla:** la primera vez se usan las reglas y se avisa; si ya había ideas, no se tocan.
- **Transcripción con Groq u OpenAI**, con permiso explícito la primera vez.
- **Ajustes:** modelo por proveedor, prueba de conexión (no gasta tokens) y texto de privacidad revisado.
- **`llm-proxy`:** escrita y probada, con la lista de proveedores vacía, porque hoy ninguno la necesita.

### Qué verifiqué (2026-12-22)

- En Chrome, con la CSP real y una clave inventada: los cuatro proveedores contestan y la app muestra "rechazó la clave". O sea, CSP y CORS dejan pasar.
- Con respuestas simuladas: JSON bueno, malo, cortado y negativas; tiempos y duraciones; reintentos; cancelar; permiso de audio. Accesibilidad (axe) en las pantallas y diálogos nuevos.

### Lo que NO verifiqué en la Fase 7

- Ninguna respuesta real de un modelo: ni la calidad de las ideas, ni que cada API acepte el pedido completo con una clave válida.
- Ninguna transcripción real con Groq u OpenAI.
- `llm-proxy` en un Netlify real.

### Prueba con tu clave

1. Ajustes → pega la clave (Groq y Gemini tienen capa gratuita) → "Probar conexión" → elige ese proveedor de ideas → Guardar.
2. Nuevo proyecto → Transcripción → pega `app/tests/fixtures/realistic.srt` (3 min) → "Con IA" → Crear.
3. Si las ideas tienen sentido, prueba con un video largo.

## Fase 7B: qué está hecho

- **Se publica con un comando** (`npm run deploy`) en Cloudflare: solo archivos estáticos, sin tarjeta ni dominio. `npm run deploy:dry` lo ensaya sin cuenta.
- **El motor de Whisper (25,6 MiB) ya no se pasa del límite:** el build lo parte en dos trozos y el navegador los une, los comprueba y los guarda. El mismo módulo servirá para ffmpeg en la Fase 8.
- **El build falla** si algún archivo pasa de 25 MiB o si hay más de 20.000.
- **Netlify eliminado:** `netlify.toml`, la función `llm-proxy` y su test. Lo que dicen de Netlify las fases anteriores es historial.

### Qué verifiqué (2026-12-22)

- `npm run deploy:dry` termina bien sin credenciales. Con el build anterior fallaba por el tamaño.
- Los 201 e2e pasan en `vite preview` y también contra el motor local de Cloudflare: rutas al recargar, cabeceras, CSP y caché.
- Transcripción con el modelo real y el motor unido, sobre Cloudflare local, con 60 s de voz sintética: 11,8 % de palabras erróneas en español y 5,1 % en inglés, sin errores de CSP y con `crossOriginIsolated` activo.
- Trozos: orden, hash incorrecto, descarga cortada, cancelación, HTML en lugar del trozo y navegador sin caché. En Chrome, además: se guardan y al recargar no se vuelven a pedir.
- `npm run dev` también carga el motor.

### Lo que NO verifiqué en la Fase 7B

- **La publicación real**, el inicio de sesión y volver a una versión anterior: necesitan tu cuenta.
- Que Cloudflare comprima los trozos en producción. Lo dice su documentación; el motor local no lo muestra.
- Firefox y Safari, igual que en las fases anteriores.

## Fase 8: qué está hecho

- **Clips MP4 en la pantalla de exportar**, creados en el navegador con ffmpeg.wasm. Modo preciso (encuadre, subtítulos y gancho grabados, H.264 + AAC) y modo rápido (copia el tramo sin recodificar).
- **De a uno o en lote**, con avance, tiempo restante y cancelación. Cancelar conserva lo terminado. Descarga suelta o en `.zip`.
- **Varios hilos con respaldo de un hilo** automático.
- **Avisos en pantalla:** es lento, usa cerca de 1 GB, la primera descarga (31 MB), qué caracteres no sabe dibujar la letra, y que los clips se pierden al salir.
- **Diagnóstico** prueba ffmpeg.wasm con un botón.
- Licencia GPL de ffmpeg: ver `THIRD_PARTY.md`.

### Qué verifiqué (2026-12-22, Chrome, i5-10400, videos sintéticos)

- **Un clip de 14 s antes que nada**, medido con ffprobe: 1080×1920, H.264 a 25 cuadros, AAC estéreo de 48 kHz, 14,00 s de video y de audio, con sonido, y se reproduce en Chrome. Tardó 8 s.
- **Después, un lote de 2**: se cancela a mitad del segundo, el primero queda, se retoma el que falta y el `.zip` trae los dos.
- **Contra la vista previa**, cuadro a cuadro y a ojo: vertical con "ver todo", 1:1 y 4:5, con gancho, "destacado" y "karaoke". Coinciden posición, tamaño, cortes de línea, colores y palabra encendida. La sombra del texto es parecida, no idéntica.
- **Corte exacto:** pidiendo 12,34 s de un video a 30 cuadros, arranca en el cuadro 371, que es el que toca (medido con ffmpeg de escritorio y los mismos argumentos).
- **Video de 4,6 GB (80 min, 1080p)** con el clip a los 79 min: 11 s. **Video girado 90°**: sale derecho y sin deformar.
- **Respaldo de un hilo**, rompiendo a propósito el otro motor: crea el clip igual.
- Modo rápido, diagnóstico y accesibilidad (axe) de la sección con clips listos.
- 750 unitarias y 206 e2e pasan en `vite preview` y también contra el motor local de Cloudflare (4 opcionales del modelo real, omitidas). `npm run deploy:dry` termina bien.

### Lo que NO verifiqué en la Fase 8

- **Un video real** de cámara, celular u OBS: tasa variable, HEVC o HDR. Un HDR puede salir con colores lavados, porque no se convierte.
- **Lotes grandes o clips de un minuto**, y equipos con poca memoria.
- **Subir un clip a YouTube, TikTok o Instagram**, o importarlo en CapCut.
- Firefox y Safari, y el sitio publicado.

### Prueba que te pido (Fase 8)

1. Abre un proyecto con un video tuyo, elige una idea y ve a **Exportar**.
2. En **Clips MP4**, pulsa **Crear** en un solo clip y descárgalo.
3. Míralo completo: que empiece y termine donde quieres, que la voz vaya con la boca y que los subtítulos se lean.
4. Si está bien, prueba con 3 clips. Si falla, usa **Copiar detalles técnicos** y pásame el texto.

## Fase 9: qué está hecho

- **Textos corregidos:** la portada prometía FCPXML para Final Cut, que no existe; decía "Sube tu video" cuando nada se sube; y un aviso prometía procesar solo un rango.
- **Accesibilidad:** enlaces del pie y botones de al menos 40 px, y marcadores de ideas más altos. En celulares angostos ya no se corta la pestaña "Ajustes" ni el título en la cola de exportación.
- **Carga:** el pie no salta, y al entrar directo a una página se ve el encabezado con "Cargando…" en vez de una pantalla vacía.
- **Error corregido:** al abrir otra dirección en la misma pestaña, la página aparecía desplazada donde había quedado la anterior.
- **Sin avisos de CSP** en la consola (los causaba `zod`).
- **El motor de OpenAI se oculta solo** cuando lo retiren (2027-02-26).

### Lighthouse (13.9.1, 2026-12-22, motor local de Cloudflare)

| Página | Rendimiento celular / PC | Accesibilidad | Buenas prácticas | SEO |
|---|---|---|---|---|
| Inicio | 100 / 100 | 100 | 100 | 100 |
| Planes | 100 / 99 | 100 | 100 | 100 |
| Ayuda | 85 / 99 | 100 | 100 | 100 |
| Diagnóstico | 73 / 97 | 100 | 100 | 100 |
| Proyectos (`/app`) | 79 / 97 | 100 | 100 | 100 |
| Nuevo proyecto | 78 / 100 | 100 | 100 | 66 (a propósito: no se indexa) |
| Ajustes | 78 / 97 | 100 | 100 | 66 (a propósito: no se indexa) |

El rendimiento en celular simula una red lenta, y el servidor local **no comprime**: el archivo principal viaja con 430 KB y comprimido son 138. Publicado debería ser más rápido, pero no está medido.

### Qué verifiqué

- 753 unitarias. Las 210 e2e pasan en los dos servidores. En la corrida completa falló una, que buscaba un texto que cambié; la corregí y repetí su archivo entero en ambos.
- Todas las pantallas, también con datos y vacías, a 320 y 1366 px: sin desbordes y sin fallos de axe (WCAG 2.2 AA y buenas prácticas), **salvo uno conocido**: a 320 px, si dos ideas comparten segundos del video, un marcador tapa parte del otro y queda chico para tocar. Se acepta porque el botón "Previsualizar" de cada idea hace lo mismo.
- `npm run deploy:dry` termina bien.
- **Historial de git revisado entero para GitHub:** sin claves, `.env`, videos ni archivos sueltos tuyos. La única "clave" es inventada, de un test.

### Lo que NO verifiqué en la Fase 9

- El sitio publicado y Lighthouse sobre él.
- Un lector de pantalla real, Firefox, Safari y un celular de verdad.
- Las pantallas de ideas, editor y exportar con Lighthouse (sí con axe).

### Lo que falta y depende de ti

1. **Publicar:** `npx cf auth login` y `npm run deploy` (paso a paso en `DEPLOY.md`).
2. **GitHub:** instalar `gh` (`winget install --id GitHub.cli`), abrir una terminal nueva y `gh auth login`. Después se crea el repositorio privado `tijo` y se sube `main`.
3. **Las pruebas con material real** de las fases 6, 7 y 8: abrir el XML en DaVinci Resolve o Premiere, probar una clave de IA y crear un clip MP4 de un video tuyo.

## Nota sobre el lint (resuelta)

`eslint.config.js` tuvo dos errores míos de configuración (un plugin declarado dos veces y un bloque de "sin reglas tipadas" que pisaba su propia opción). Un hook de protección del entorno bloquea editar ese archivo; **pedí autorización al usuario por separado para cada uno de los dos cambios** y apliqué solo esas dos líneas por shell, sin quitar ni aflojar ninguna regla. Con eso, ESLint (incluidas las reglas de hooks de React 19 y de jsx-a11y) pasa sin errores ni advertencias.

## Lo que NO verifiqué

- Firefox y Safari (solo probé Chrome 159). El aviso de "funciones limitadas" se probó **simulando** el user agent de Firefox sobre Chrome; no se abrió Tijo en un Firefox o Safari reales.
- Un lector de pantalla real (NVDA, VoiceOver). axe es una comprobación automática, no la sustituye.
- Un despliegue real (ver la Fase 7B).

## Registro de `TODO(fase N)`

| Dónde | Qué falta |
|---|---|
| `src/ui/editor/FramePanel.tsx` | Después de la beta: "seguir al rostro" |
| (sin código todavía) | Después de la beta: alinear con el audio una transcripción sin tiempos |
| `src/ui/pages/Export.tsx` | FCPXML (opcional) sin hacer: se muestra "Próximamente" |

## Notas del entorno

- Los commits usan la identidad local `Tijo dev <dev@tijo.invalid>` (no había identidad global de git). Cámbiala con `git config user.name "Tu nombre"` y `git config user.email "tu@correo"`; los commits ya hechos conservan la anterior.
- El eslogan ahora es **"Creemos juntos"** (en inglés "Let's create together"): lo pediste tú y ya estaba en tu cambio del título de `app/index.html`, que entró en el commit del eslogan. El texto vive en `meta.title`, `landing.hero.title` y `footer.tagline` de los diccionarios i18n.
- Hay hooks de verificación en tu entorno (plugin `ecc`) que piden "hechos" antes de crear o editar cada archivo y bloquean cambios a la configuración de lint/formato. Funcionan, pero añaden fricción; si prefieres menos, se pueden relajar en tu configuración.

## Pruebas manuales que te pido (Fase 1)

1. `cd app && npm install && npm run dev`, abre http://localhost:5173 y revisa la landing en tu navegador y en tu móvil.
2. Cambia de tema y de idioma; recarga y confirma que se recuerdan.
3. Pon el enlace de tu canal de YouTube en `app/.env.local` (ver `app/.env.example`).
