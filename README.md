# Tijo

De un video largo, muchos Shorts. Tijo toma un video largo (podcast, stream, tutorial, vlog, clase), propone ideas de Shorts con título, gancho y puntaje, y te deja exportar la línea de tiempo a tu editor o clips con subtítulos.

- **Tu video no sale de tu navegador.** Todo el procesamiento pesado ocurre en tu equipo.
- **Gratis, sin cuenta, sin tarjeta, sin analítica.** Se despliega en el plan gratuito de Netlify.
- Solo TypeScript. Sin backend propio (como mucho, una función mínima de Netlify para llamadas a IA).

> Estado: **Fase 3 de 9** (proyectos, transcripción SRT/VTT e ideas sin IA). Mira [`PROGRESS.md`](PROGRESS.md).

## Cómo correrlo

Necesitas Node 22.22 o más (recomendado 24, ver `app/.nvmrc`).

```bash
cd app
npm install
npm run dev        # http://localhost:5173
npm run check      # tipos + lint + formato + pruebas + build
npm run test:e2e   # pruebas en navegador (usa tu Chrome instalado)
```

Para las pruebas e2e hace falta Google Chrome instalado. Si no lo tienes: `set PW_CHANNEL=` y `npx playwright install chromium` (en PowerShell: `$env:PW_CHANNEL=""`).

## Estructura

```
brand/        identidad de marca (única fuente de verdad: colores, logos, fuente)
app/          la aplicación desplegable
  src/core/       lógica pura, sin React ni DOM (lo más probado)
  src/ui/         React: páginas, componentes, estado
  src/i18n/       textos es/en
  src/plans/      planes y límites (solo la beta está activa)
  public/_headers cabeceras de seguridad y caché de Netlify (fuente única, CSP incluida)
  scripts/        sync-brand.mjs: regenera tokens, fuentes, logos e iconos desde brand/
  tests/          unit (Vitest) y e2e (Playwright + axe)
docs/         documentación técnica (formato de proyecto, en la Fase 6)
```

## Marca

`brand/` manda. Si cambias algo ahí, ejecuta `npm run brand:sync` (dentro de `app/`) para regenerar lo derivado (`tokens.css`, fuentes, logos, favicons, imagen social). Sus salidas se versionan; el build de Netlify no necesita regenerarlas.

## Decisiones y despliegue

- [`DECISIONS.md`](DECISIONS.md): qué elegí, por qué y qué descarté (con las verificaciones en documentación oficial y su fecha).
- [`DEPLOY.md`](DEPLOY.md): cómo publicar en Netlify desde Windows, **y cuántos créditos gasta cada cosa**.
- [`THIRD_PARTY.md`](THIRD_PARTY.md): licencias de lo que usa el proyecto.
