# Tijo: guía de marca

**Tijo** es una herramienta que toma un video largo y propone muchas ideas de Shorts. Nombre elegido porque no mostró conflictos en una búsqueda en Google (verificar usuario y dominio antes de publicar).

## Principios
- **Oscuro primero.** El tema oscuro es el principal. El tema claro existe, pero es secundario.
- **Proporción de color:** ~60% neutros oscuros (`bg-deep`, `bg`, `surface`), ~25% marrones y bordes (`earth`, `border`), ~10% oro (`gold`), ~5% esmeralda (`accent`).
- **Oro** es el primario (botones, enlaces, foco). **Esmeralda** es el acento distintivo y se usa poco: puntos de los logos, estados de éxito, momento destacado (por ejemplo, el idea con mejor puntaje). **El rojo es solo error.**
- Sin gradientes azul-violeta, sin tarjetas con borde izquierdo de color, sin emojis decorativos. El único degradado de la marca es el dorado del logo.

## Archivos
- `tokens.json`: fuente de verdad (colores por tema, tipografía, espaciado, radios).
- `tokens.css`: las mismas variables como CSS (`--bg`, `--ink`, `--gold`, ...). Tema oscuro por defecto; el claro con `data-theme="light"` en `<html>`.
- `logos/`: wordmark (oscuro, claro, blanco, negro) y avatar (la T), SVG y PNG.
- `fonts/`: Fascinate (licencia OFL, uso comercial libre; incluye `OFL.txt`).

## Logo
- Wordmark "Tijo" en Fascinate; los puntos de la **i** y la **j** van en esmeralda. Sobre fondo oscuro: `tijo-logo-dark.svg` (degradado dorado). Sobre claro: `tijo-logo-light.svg`.
- Avatar: la **T** dorada sobre cuadrado redondeado oscuro (`tijo-avatar.svg`). Úsalo como favicon, ícono de app e imagen de perfil.
- Espacio libre alrededor del logo: como mínimo la altura de la "i" (sin el punto).
- No recolorear, no estirar, no ponerle sombras ni efectos.

## Tipografía
- **Fascinate**: solo logo y títulos display grandes (≥ 28 px). Nunca en párrafos ni botones.
- **DM Sans**: interfaz y texto. **JetBrains Mono**: timecodes y datos técnicos.
- Fuentes de Google (DM Sans, JetBrains Mono): descárgalas y sírvelas desde el propio sitio (self-host, archivos woff2); no cargar desde CDN externos.

## Contraste (WCAG, verificado)
Texto principal sobre `bg` 16.3:1; `ink-muted` sobre `bg` 8.6:1; `gold` sobre `bg` 9.2:1; `on-gold` sobre `gold` 9.2:1; `accent` sobre `bg` 9.4:1. En tema claro: `ink` 16.1:1, `gold` 4.9:1, `accent` 6.3:1. Mantener texto normal ≥ 4.5:1 y elementos de interfaz ≥ 3:1 en ambos temas.

## Voz
Español neutro, trato informal y cercano, frases cortas. Directo, sin jerga innecesaria. Ejemplo: "Sube tu video largo. Tijo te muestra los mejores momentos para Shorts."
