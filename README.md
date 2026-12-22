# Tijo

Creemos juntos. Tijo toma un video largo (podcast, stream, tutorial, vlog, clase), propone ideas de Shorts con título, gancho y puntaje, y te deja exportar la línea de tiempo a tu editor o clips con subtítulos.

- **Tu video no sale de tu navegador.** Todo el procesamiento pesado ocurre en tu equipo.
- **Gratis, sin cuenta, sin tarjeta, sin analítica.** Se despliega en el plan gratuito de Netlify.
- Solo TypeScript. Sin backend propio (como mucho, una función mínima de Netlify para llamadas a IA).

> Estado: **Fase 7 de 9** (proyectos, transcripción SRT/VTT, transcripción de video y audio con Whisper en tu navegador, ideas sin IA o con tu propia clave de IA, editor de clip y exportación a XML de Final Cut 7, EDL, SRT/VTT, CSV y ZIP). Mira [`PROGRESS.md`](PROGRESS.md).

## Cómo correrlo

Necesitas Node 22.22 o más (recomendado 24, ver `app/.nvmrc`).

```bash
cd app
npm install
npm run dev        # http://localhost:5173
npm run check      # tipos + lint + formato + pruebas + build
npm run test:e2e   # pruebas en navegador (usa tu Chrome instalado)
```

Con un video o audio, Tijo lo transcribe **en tu navegador** (Whisper): la primera vez descarga el modelo (~80 MB, desde Hugging Face) y queda guardado. Para probar con voz de verdad, en Windows: `node scripts/make-speech-sample.mjs` genera muestras con voz sintética y el texto que dicen, y `set TIJO_E2E_WHISPER=1` + `npm run test:e2e -- tests/e2e/whisper.spec.ts` mide errores de palabras y de tiempos con el **modelo real** (opcional: descarga el modelo en cada corrida).

Para las pruebas e2e hace falta Google Chrome instalado. Si no lo tienes: `set PW_CHANNEL=` y `npx playwright install chromium` (en PowerShell: `$env:PW_CHANNEL=""`).

## Estructura

```
brand/        identidad de marca (única fuente de verdad: colores, logos, fuente)
app/          la aplicación desplegable
  src/core/       lógica pura, sin React ni DOM (lo más probado)
  src/audio/      lectura del audio por bloques (mediabunny + WebCodecs)
  src/workers/    workers: lectura de audio y Whisper
  src/providers/  motores intercambiables (ideas; transcripción)
  src/storage/    IndexedDB, análisis y procesamiento por bloques con reanudación
  src/ui/         React: páginas, componentes, estado
  src/i18n/       textos es/en
  src/plans/      planes y límites (solo la beta está activa)
  public/_headers cabeceras de seguridad y caché de Netlify (fuente única, CSP incluida)
  scripts/        sync-brand.mjs (marca), make-sample-video.mjs y make-speech-sample.mjs (muestras de prueba),
                  validate-xml.ts (`npm run validate:xml [archivos.xml]`: revisa el XML de Final Cut 7 exportado)
  tests/          unit (Vitest) y e2e (Playwright + axe)
docs/         documentación técnica (FORMATO_PROYECTO.md: el .tijo.json y el .csv)
```

## Marca

`brand/` manda. Si cambias algo ahí, ejecuta `npm run brand:sync` (dentro de `app/`) para regenerar lo derivado (`tokens.css`, fuentes, logos, favicons, imagen social). Sus salidas se versionan; el build de Netlify no necesita regenerarlas.

## Decisiones y despliegue

- [`DECISIONS.md`](DECISIONS.md): qué elegí, por qué y qué descarté (con las verificaciones en documentación oficial y su fecha).
- [`DEPLOY.md`](DEPLOY.md): cómo publicar en Netlify desde Windows, **y cuántos créditos gasta cada cosa**.
- [`THIRD_PARTY.md`](THIRD_PARTY.md): licencias de lo que usa el proyecto.
