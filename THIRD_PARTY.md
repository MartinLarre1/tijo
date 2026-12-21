# Componentes de terceros y licencias

Licencias leídas del `package.json` de cada paquete instalado el 2026-12-20. Se actualizará en cada fase que añada dependencias (Whisper local, ffmpeg.wasm, etc.).

## Se distribuyen con la app (llegan al navegador)

| Paquete | Licencia | Para qué |
|---|---|---|
| react, react-dom | MIT | Interfaz |
| react-router | MIT | Rutas |
| zustand | MIT | Estado de la interfaz |
| idb | ISC (licencia permisiva, equivalente a MIT) | Capa tipada sobre IndexedDB |
| zod | MIT | Validar los archivos `.tijo.json` que se importan |

## Fuentes (se sirven desde `public/fonts/`, con su licencia al lado)

| Fuente | Licencia | Archivo de licencia |
|---|---|---|
| Fascinate | SIL OFL 1.1 | `public/fonts/OFL-Fascinate.txt` |
| DM Sans | SIL OFL 1.1 | `public/fonts/OFL-DMSans.txt` |
| JetBrains Mono | SIL OFL 1.1 | `public/fonts/OFL-JetBrainsMono.txt` |

La licencia OFL permite uso comercial y redistribución con la fuente, siempre que se incluya el texto de la licencia.

## Solo para desarrollo (no llegan al navegador del usuario)

| Paquete | Licencia |
|---|---|
| vite, @vitejs/plugin-react, vitest | MIT |
| typescript | Apache-2.0 |
| eslint, typescript-eslint, eslint-plugin-react-hooks, eslint-plugin-react-refresh, eslint-plugin-jsx-a11y, prettier | MIT |
| @playwright/test | Apache-2.0 |
| sharp (genera iconos e imagen social) | Apache-2.0 |
| wawoff2 (convierte Fascinate a woff2) | MIT |
| fake-indexeddb (IndexedDB falsa para las pruebas de almacenamiento) | Apache-2.0 |
| @fontsource-variable/dm-sans, @fontsource-variable/jetbrains-mono (origen de los archivos de fuente) | OFL-1.1 |
| **@axe-core/playwright** (auditoría de accesibilidad) | **MPL-2.0** |

Nota sobre `@axe-core/playwright`: es la única dependencia que no es MIT/Apache/BSD/OFL. Es copyleft de nivel de archivo (MPL-2.0) y solo se ejecuta en las pruebas; no se incluye en el sitio publicado ni se modifica, así que no impone obligaciones sobre el código de Tijo.
