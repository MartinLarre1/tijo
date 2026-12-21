# Progreso de Tijo

Última actualización: 2026-12-20

## Resumen

| Fase | Estado |
|---|---|
| 1. Base, marca y páginas estáticas | **Hecha y verificada** (`npm run check` en verde; 105 pruebas unitarias + 72 e2e) |
| 2. Datos y proyectos | Pendiente |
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
| Pruebas unitarias (Vitest) | 105 pasan: i18n (paridad es/en, enlaces seguros), tokens idénticos a `brand/`, contraste WCAG de los pares reales en ambos temas, cabeceras/CSP, navegador, planes, tema, enlaces seguros, sitemap/robots |
| Prettier | Todo conforme |
| Build de producción | Pasa; sin avisos |
| e2e en Chrome real contra `dist/` servido con las cabeceras reales (72 en total: 22 de humo, 24 de axe, 26 capturas) | Navegación, tema, idioma, teclado, foco visible, menú móvil, "reducir movimiento", SEO, caché, 0 errores de consola/CSP, **0 peticiones externas**, **0 cookies** |
| Accesibilidad automática (axe-core, WCAG 2.0/2.1 A y AA, con contraste) | 24 combinaciones sin violaciones: 6 rutas × 2 temas × escritorio/móvil |
| Revisión visual de capturas (escritorio 1440 y móvil 375, ambos temas) | Hecha por mí; encontró y corregí 3 defectos (ver abajo) |
| `_headers` y redirección con los analizadores oficiales de Netlify (`@netlify/headers-parser`, `@netlify/redirect-parser`) | 0 errores; la regla SPA no es `force`, así que los archivos reales se sirven primero |

Defectos que cazaron las pruebas y la revisión visual (ya corregidos y cubiertos por pruebas):
1. axe: el botón de idioma mostraba "EN" pero su nombre accesible era otro (WCAG 2.5.3). Ahora muestra "English"/"Español" con su propio `lang`.
2. Revisión visual: la hamburguesa se veía en escritorio y el botón principal en móvil; el CSS global pisaba al del módulo por el orden de carga. Corregido el orden y la especificidad.
3. Revisión visual: las líneas del menú móvil no ocupaban todo el ancho.
4. Contraste: en tema claro el enlace en hover con `--gold-bright` no llegaba a 4.5:1; usa `--gold-deep`.

Tamaño (landing): JS principal 362,8 KB sin comprimir y **115,1 KB en gzip**; CSS 18,2 KB / 4,6 KB gzip. El objetivo (< 250 KB) se cumple **en gzip**, no sin comprimir. Las demás páginas son trozos de 0,5 a 3,7 KB cargados bajo demanda.

## Nota sobre el lint (resuelta)

`eslint.config.js` tuvo dos errores míos de configuración (un plugin declarado dos veces y un bloque de "sin reglas tipadas" que pisaba su propia opción). Un hook de protección del entorno bloquea editar ese archivo; **pedí autorización al usuario por separado para cada uno de los dos cambios** y apliqué solo esas dos líneas por shell, sin quitar ni aflojar ninguna regla. Con eso, ESLint (incluidas las reglas de hooks de React 19 y de jsx-a11y) pasa sin errores ni advertencias.

## Lo que NO verifiqué

- Firefox y Safari (solo probé Chrome 159). La app avisa de funciones limitadas, pero no la probé allí.
- Un lector de pantalla real (NVDA, VoiceOver). axe es una comprobación automática, no la sustituye.
- Lighthouse (queda para la Fase 9).
- Un despliegue real en Netlify. Solo validé la configuración con sus analizadores. No verifiqué que `tijo.netlify.app` esté libre.
- COOP/COEP y `crossOriginIsolated`: diferidos a las fases 4/8 (ver `DECISIONS.md`).

## Registro de `TODO(fase N)`

| Dónde | Qué falta |
|---|---|
| `src/routes.tsx`, `src/ui/pages/AppPlaceholder.tsx` | Fase 2: proyectos, nuevo proyecto y ajustes reemplazan la pantalla provisional de `/app/*` |
| `src/ui/state/preferences.ts` | Fase 2: el resto de ajustes va a IndexedDB (tema e idioma se quedan en `localStorage` por el script de tema) |
| `src/ui/pages/Diagnostics.tsx` | Fase 8: prueba real de ffmpeg.wasm |
| `public/_headers` | Fase 4: dominios de Hugging Face en `connect-src`; Fase 4/8: `'wasm-unsafe-eval'` y COOP/COEP; Fase 7: APIs de IA en `connect-src` |

## Notas del entorno

- Los commits usan la identidad local `Tijo dev <dev@tijo.invalid>` (no había identidad global de git). Cámbiala con `git config user.name "Tu nombre"` y `git config user.email "tu@correo"`; los commits ya hechos conservan la anterior.
- Hay hooks de verificación en tu entorno (plugin `ecc`) que piden "hechos" antes de crear o editar cada archivo y bloquean cambios a la configuración de lint/formato. Funcionan, pero añaden fricción; si prefieres menos, se pueden relajar en tu configuración.

## Pruebas manuales que te pido (Fase 1)

1. `cd app && npm install && npm run dev`, abre http://localhost:5173 y revisa la landing en tu navegador y en tu móvil.
2. Cambia de tema y de idioma; recarga y confirma que se recuerdan.
3. Comprueba si `tijo.netlify.app` está libre (o elige otro nombre) y pon el enlace de tu canal de YouTube en `app/.env.local` (ver `app/.env.example`).
