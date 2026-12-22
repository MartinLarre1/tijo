// Sincroniza los recursos de marca (carpeta `brand/`) con la app.
//
// Uso:  npm run brand:sync
//
// Genera, a partir de `brand/` (única fuente de verdad):
//   - src/styles/tokens.css        (copia idéntica; solo cambia la ruta de la fuente Fascinate)
//   - public/fonts/*               (Fascinate en woff2 + DM Sans y JetBrains Mono variables + licencias OFL)
//   - public/brand/*.svg           (logos sin el bloque <metadata> C2PA, que pesa ~4 KB y no se ve)
//   - public/favicon.svg, favicon.ico, favicon-32.png, apple-touch-icon.png, icon-192.png, icon-512.png
//   - public/og-image.png          (1200x630: wordmark sobre el color --bg)
//
// Las salidas SE VERSIONAN. Este script no corre dentro de `npm run build`,
// así el build no necesita `sharp` ni `wawoff2`.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import sharp from 'sharp';
import wawoff2 from 'wawoff2';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(here, '..');
const brandDir = resolve(appDir, '..', 'brand');
const publicDir = join(appDir, 'public');
const fontsOut = join(publicDir, 'fonts');
const brandOut = join(publicDir, 'brand');
const stylesOut = join(appDir, 'src', 'styles');

for (const dir of [fontsOut, brandOut, stylesOut]) mkdirSync(dir, { recursive: true });

const log = (msg) => console.log(`  ${msg}`);

// ---------------------------------------------------------------------------
// 1. tokens.css
// ---------------------------------------------------------------------------
console.log('tokens.css');
{
  const original = readFileSync(join(brandDir, 'tokens.css'), 'utf8');
  const fontSrc = 'src: url("./fonts/Fascinate-Regular.ttf") format("truetype");';
  if (!original.includes(fontSrc)) {
    throw new Error(
      'brand/tokens.css cambió: no encuentro el @font-face de Fascinate. Revisa este script.',
    );
  }
  const out =
    '/* GENERADO por scripts/sync-brand.mjs desde brand/tokens.css. No lo edites a mano. */\n' +
    original.replace(fontSrc, 'src: url("/fonts/Fascinate-Regular.woff2") format("woff2");');
  // Se formatea con la misma configuración de Prettier que el resto del proyecto, para que
  // `npm run format:check` pase. Cambia solo el estilo (comillas, saltos de línea), no los valores.
  const target = join(stylesOut, 'tokens.css');
  const prettierConfig = (await resolveConfig(target)) ?? {};
  writeFileSync(target, await format(out, { ...prettierConfig, parser: 'css' }));
  log('src/styles/tokens.css (formateado con Prettier)');
}

// ---------------------------------------------------------------------------
// 2. Fuentes
// ---------------------------------------------------------------------------
console.log('fuentes');
{
  const ttf = readFileSync(join(brandDir, 'fonts', 'Fascinate-Regular.ttf'));
  const woff2 = Buffer.from(await wawoff2.compress(ttf));
  writeFileSync(join(fontsOut, 'Fascinate-Regular.woff2'), woff2);
  log(`Fascinate-Regular.woff2 (${ttf.length} -> ${woff2.length} bytes)`);

  const nm = join(appDir, 'node_modules');
  const variable = [
    ['@fontsource-variable/dm-sans', 'dm-sans-latin-wght-normal.woff2'],
    ['@fontsource-variable/dm-sans', 'dm-sans-latin-ext-wght-normal.woff2'],
    ['@fontsource-variable/jetbrains-mono', 'jetbrains-mono-latin-wght-normal.woff2'],
    ['@fontsource-variable/jetbrains-mono', 'jetbrains-mono-latin-ext-wght-normal.woff2'],
  ];
  for (const [pkg, file] of variable) {
    copyFileSync(join(nm, pkg, 'files', file), join(fontsOut, file));
    log(file);
  }

  // Licencias OFL: obligatorio acompañarlas al distribuir las fuentes.
  copyFileSync(join(brandDir, 'fonts', 'OFL.txt'), join(fontsOut, 'OFL-Fascinate.txt'));
  copyFileSync(
    join(nm, '@fontsource-variable/dm-sans', 'LICENSE'),
    join(fontsOut, 'OFL-DMSans.txt'),
  );
  copyFileSync(
    join(nm, '@fontsource-variable/jetbrains-mono', 'LICENSE'),
    join(fontsOut, 'OFL-JetBrainsMono.txt'),
  );
  log('licencias OFL');
}

// ---------------------------------------------------------------------------
// 3. Logos (SVG sin metadatos C2PA)
// ---------------------------------------------------------------------------
console.log('logos');
const stripMetadata = (svg) =>
  svg.replace(/<metadata>[\s\S]*?<\/metadata>/g, '').replace(/\sxmlns:c2pa="[^"]*"/g, '');

const logoFiles = [
  'tijo-logo-dark.svg',
  'tijo-logo-light.svg',
  'tijo-logo-mono-white.svg',
  'tijo-logo-mono-black.svg',
  'tijo-avatar.svg',
];
const cleanSvgs = {};
for (const file of logoFiles) {
  const src = join(brandDir, 'logos', file);
  if (!existsSync(src)) throw new Error(`Falta brand/logos/${file}`);
  const clean = stripMetadata(readFileSync(src, 'utf8'));
  cleanSvgs[file] = clean;
  writeFileSync(join(brandOut, file), clean);
  log(`${file} (${clean.length} bytes)`);
}
writeFileSync(join(publicDir, 'favicon.svg'), cleanSvgs['tijo-avatar.svg']);
log('favicon.svg');

// ---------------------------------------------------------------------------
// 4. Iconos PNG / ICO a partir del avatar
// ---------------------------------------------------------------------------
console.log('iconos');
const bgColor = /--bg:\s*(#[0-9A-Fa-f]{6})/.exec(
  readFileSync(join(brandDir, 'tokens.css'), 'utf8'),
)?.[1];
if (!bgColor) throw new Error('No encuentro --bg en brand/tokens.css');

const avatar = Buffer.from(cleanSvgs['tijo-avatar.svg']);
const renderAvatar = (size) =>
  sharp(avatar, { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();

for (const [name, size] of [
  ['favicon-32.png', 32],
  ['icon-192.png', 192],
  ['icon-512.png', 512],
]) {
  writeFileSync(join(publicDir, name), await renderAvatar(size));
  log(`${name}`);
}

// iOS no admite transparencia: aplana sobre --bg y deja que iOS redondee las esquinas.
writeFileSync(
  join(publicDir, 'apple-touch-icon.png'),
  await sharp(avatar, { density: 384 })
    .resize(180, 180)
    .flatten({ background: bgColor })
    .png({ compressionLevel: 9 })
    .toBuffer(),
);
log('apple-touch-icon.png');

// `sharp` no escribe .ico: armamos uno con PNG incrustados (cabecera 6 B + entradas de 16 B + PNG).
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reservado
  header.writeUInt16LE(1, 2); // tipo 1 = icono
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt16LE(1, 4); // planos
    e.writeUInt16LE(32, 6); // bits por píxel
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}
const icoImages = [];
for (const size of [16, 32, 48]) icoImages.push({ size, data: await renderAvatar(size) });
writeFileSync(join(publicDir, 'favicon.ico'), buildIco(icoImages));
log('favicon.ico (16, 32, 48)');

// ---------------------------------------------------------------------------
// 5. Imagen social 1200x630: wordmark sobre --bg
// ---------------------------------------------------------------------------
console.log('imagen social');
{
  const width = 1200;
  const height = 630;
  const logoWidth = 660;
  const logo = await sharp(Buffer.from(cleanSvgs['tijo-logo-dark.svg']), { density: 144 })
    .resize({ width: logoWidth })
    .png()
    .toBuffer();
  const meta = await sharp(logo).metadata();
  const og = await sharp({
    create: { width, height, channels: 3, background: bgColor },
  })
    .composite([
      {
        input: logo,
        left: Math.round((width - logoWidth) / 2),
        top: Math.round((height - (meta.height ?? 0)) / 2),
      },
    ])
    .png({ compressionLevel: 9 })
    .toBuffer();
  writeFileSync(join(publicDir, 'og-image.png'), og);
  log(`og-image.png (${width}x${height}, fondo ${bgColor})`);
}

console.log('\nListo. Recursos de marca sincronizados.');
