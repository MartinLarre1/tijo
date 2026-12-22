# Componentes de terceros y licencias

Licencias leídas del `package.json` de cada paquete instalado (Fases 1-2: 2026-12-20; Fases 4 y 6: 2026-12-21). Fase 8: 2026-12-22.

## Se distribuyen con la app (llegan al navegador)

| Paquete | Licencia | Para qué |
|---|---|---|
| react, react-dom | MIT | Interfaz |
| react-router | MIT | Rutas |
| zustand | MIT | Estado de la interfaz |
| idb | ISC (licencia permisiva, equivalente a MIT) | Capa tipada sobre IndexedDB |
| zod | MIT | Validar los archivos `.tijo.json` que se importan |
| **@huggingface/transformers** 4.3.2 | Apache-2.0 | Whisper local (transcripción en el navegador) |
| onnxruntime-web 1.31.0-dev (lo trae transformers.js) | MIT | Ejecuta el modelo; sus dos archivos (`.mjs` y `.wasm` de 27 MB, partido en trozos sin modificarlo) se sirven desde nuestro sitio, no desde un CDN |
| **mediabunny** 1.66.8 | **MPL-2.0** | Lee el audio de MP4, MOV, MKV, WebM, MP3, WAV… por bloques, con WebCodecs |
| fflate 0.8.4 | MIT | Arma el `.zip` de la exportación (se carga solo al exportar) |
| **@ffmpeg/core** y **@ffmpeg/core-mt** 0.13.0 | **GPL-2.0-or-later** | FFmpeg compilado a WebAssembly (con x264, libass y otras): crea los clips MP4. Se descarga solo al crear un clip o al probarlo en Diagnóstico |
| @ffmpeg/ffmpeg y @ffmpeg/types 0.13.0 | MIT | Maneja el motor desde la página |
| @expo-google-fonts/dm-sans 0.4.2 | MIT (paquete) y OFL-1.1 (fuente) | DM Sans Bold y ExtraBold en TTF, para grabar los subtítulos (libass no lee woff2 variable) |

Nota sobre **ffmpeg.wasm (GPL)**: es la segunda excepción a "licencias permisivas", y estaba prevista. x264, el codificador de H.264, es GPL y no hay una versión permisiva de FFmpeg con H.264 y subtítulos. Lo que implica:

- Se distribuye **sin modificar** (se parte en trozos y se une idéntico, comprobado por hash). Junto al sitio van el texto de la GPL (`public/licenses/GPL-2.0.txt`) y un aviso con el enlace al código fuente de esa versión exacta (`public/licenses/ffmpeg.txt`), enlazado desde la sección "Clips MP4".
- Corre en su propio worker y Tijo solo le pasa argumentos y archivos. La lectura habitual es que son programas separados, pero **no es asesoramiento legal**: si algún día Tijo se cobra o se publica con una licencia cerrada, conviene consultarlo antes.
- El campo `license` de `@ffmpeg/core` dice GPL-2.0-or-later, aunque el archivo LICENSE del paquete trae el texto MIT de sus scripts. Vale lo primero: es lo que corresponde al binario.
- H.264 y AAC pueden tener patentes según el país y el uso, aparte de la licencia del código.

Nota sobre `mediabunny`: es una **excepción deliberada** a "licencias permisivas" de los requisitos en lo que llega al navegador. MPL-2.0 es copyleft de nivel de archivo: obliga a ofrecer el código de **sus** archivos si los modificas y distribuyes, no a abrir el resto de Tijo. Se usa sin modificar. Las alternativas eran ffmpeg.wasm (LGPL/GPL, ~30 MB y mucho más lento) o decodificar el archivo entero en memoria (imposible con un video de horas). Decisión en `DECISIONS.md` (Fase 4).

## Modelos de Whisper (se descargan desde Hugging Face a tu navegador, no se incluyen en el sitio)

| Modelo | Licencia de los pesos | Notas |
|---|---|---|
| `onnx-community/whisper-tiny_timestamped` (commit `517244293732…`) | Apache-2.0 (los pesos originales `openai/whisper-tiny`) | **La ficha de esta conversión ONNX no declara licencia**: se anota la del modelo original |
| `onnx-community/whisper-base_timestamped` (commit `608c49e61301…`) | Apache-2.0 (`openai/whisper-base`) | Igual que arriba |

Se fijan por commit y se guardan en la Cache Storage del navegador (`transformers-cache`) la primera vez; después no se vuelven a descargar.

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
| **cf** 1.3.0 (CLI de Cloudflare, para publicar) | MIT o Apache-2.0 |
| **@cloudflare/vite-plugin** 2.2.3 y miniflare (probar en local con el motor de Cloudflare) | MIT |
| workerd (el motor de Cloudflare, lo traen los dos anteriores) | Apache-2.0 |
| sharp (genera iconos e imagen social) | Apache-2.0 |
| wawoff2 (convierte Fascinate a woff2) | MIT |
| fake-indexeddb (IndexedDB falsa para las pruebas de almacenamiento) | Apache-2.0 |
| fast-xml-parser 5.12.1 (`npm run validate:xml`) y sus dependencias (strnum, fast-xml-builder, @nodable/entities, anynum, is-unsafe, path-expression-matcher, xml-naming) | MIT |
| @fontsource-variable/dm-sans, @fontsource-variable/jetbrains-mono (origen de los archivos de fuente) | OFL-1.1 |
| **@axe-core/playwright** (auditoría de accesibilidad) | **MPL-2.0** |

Nota sobre `@axe-core/playwright`: es la única dependencia que no es MIT/Apache/BSD/OFL. Es copyleft de nivel de archivo (MPL-2.0) y solo se ejecuta en las pruebas; no se incluye en el sitio publicado ni se modifica, así que no impone obligaciones sobre el código de Tijo.
