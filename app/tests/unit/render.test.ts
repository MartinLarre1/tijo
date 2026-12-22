import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCaptions, captionLayout } from '../../src/core/captions';
import { defaultEdits } from '../../src/core/clip';
import {
  ASS_FONT_SCALE,
  buildAss,
  CLIP_COLORS,
  unsupportedCharacters,
  wrapText,
  type AssInput,
} from '../../src/core/render/ass';
import {
  outputSize,
  renderArgs,
  videoFilter,
  type RenderSpec,
} from '../../src/core/render/command';
import type { ClipEdits } from '../../src/core/types';
import { parseTokens } from '../helpers/contrast';

const FONTS = ['700Bold/DMSans_700Bold', '800ExtraBold/DMSans_800ExtraBold'].map((name) =>
  readFileSync(
    resolve(import.meta.dirname, `../../node_modules/@expo-google-fonts/dm-sans/${name}.ttf`),
  ),
);

/** Dónde empieza cada tabla de un TTF. */
function tables(font: Buffer): Record<string, number> {
  const found: Record<string, number> = {};
  for (let i = 0; i < font.readUInt16BE(4); i++) {
    const at = 12 + i * 16;
    found[font.toString('latin1', at, at + 4)] = font.readUInt32BE(at + 8);
  }
  return found;
}

/** Los tramos de caracteres que la fuente sabe dibujar (tabla cmap, formato 4). */
function coverage(font: Buffer): (code: number) => boolean {
  const cmap = tables(font).cmap!;
  const ranges: [number, number][] = [];
  for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
    const at = cmap + font.readUInt32BE(cmap + 8 + i * 8);
    if (font.readUInt16BE(at) !== 4) continue;
    const segments = font.readUInt16BE(at + 6) / 2;
    for (let s = 0; s < segments; s++)
      ranges.push([
        font.readUInt16BE(at + 16 + segments * 2 + s * 2),
        font.readUInt16BE(at + 14 + s * 2),
      ]);
  }
  return (code) => ranges.some(([from, to]) => code >= from && code <= to);
}

const words = ['Hola', 'gente,', 'esto', 'es', 'una', 'prueba.'].map((text, i) => ({
  text,
  start: 10 + i * 0.5,
  end: 10.4 + i * 0.5,
}));
const range = { start: 10, end: 14 };

function input(
  captions: Partial<ClipEdits['captions']> = {},
  extra: Partial<AssInput> = {},
): AssInput {
  const all = { ...defaultEdits(range).captions, ...captions };
  const blocks = buildCaptions(words as never, range, captionLayout(all), all.textOverrides);
  return {
    range,
    size: { width: 1080, height: 1920 },
    captions: all,
    cues: blocks.flatMap((block) => block.cues),
    measure: (text) => text.length * 0.55,
    ...extra,
  };
}
const dialogues = (ass: string | null, style?: string) =>
  (ass ?? '')
    .split('\n')
    .filter((line) => line.startsWith('Dialogue:') && (!style || line.split(',')[3] === style));
const seconds = (stamp: string) =>
  stamp.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

describe('subtítulos ASS', () => {
  it('usa los colores del tema oscuro de la marca', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../../src/styles/tokens.css'), 'utf8');
    const { dark } = parseTokens(css);
    for (const [name, value] of Object.entries(CLIP_COLORS)) expect(dark[name], name).toBe(value);
  });

  it('la escala de la letra sale de las medidas reales de las dos fuentes', () => {
    for (const font of FONTS) {
      const { head, 'OS/2': os2 } = tables(font);
      const height = font.readUInt16BE(os2! + 74) + font.readUInt16BE(os2! + 76);
      expect(height / font.readUInt16BE(head! + 18)).toBeCloseTo(ASS_FONT_SCALE, 5);
    }
  });

  it('avisa exactamente de lo que la fuente no tiene (hasta U+FFFF, sin controles ni invisibles)', () => {
    const [bold, extraBold] = FONTS.map(coverage);
    // Nada de lo que se da por bueno puede faltar en la fuente: saldría un cuadrado vacío.
    for (let code = 0x21; code < 0xd800; code++) {
      const char = String.fromCharCode(code);
      if (/\s|\p{C}|\p{Variation_Selector}/u.test(char) || char.normalize('NFC') !== char) continue;
      if (unsupportedCharacters(char).length === 0)
        expect(bold!(code) && extraBold!(code), `U+${code.toString(16)}`).toBe(true);
    }
    expect(unsupportedCharacters('¿Qué tal, ñandú? «¡Sí!» — 50 % … €')).toEqual([]);
    expect(unsupportedCharacters('Año nuevo 🎉🎉 日本 ❤️')).toEqual(['🎉', '日', '本', '❤']);
    expect(unsupportedCharacters('An\u0303o')).toEqual([]); // la ñ escrita en dos partes
  });

  it('sin subtítulos ni gancho no hay archivo', () => {
    expect(buildAss(input({}, { cues: [] }))).toBeNull();
    expect(buildAss(input({}, { cues: [], hookText: ' 🎉 ' }))).toBeNull();
  });

  it('los eventos de una línea se tocan sin pisarse y quedan dentro del clip', () => {
    for (const style of ['clean', 'highlight', 'karaoke'] as const) {
      const lines = dialogues(buildAss(input({ style })));
      expect(lines.length).toBeGreaterThan(0);
      const rows = new Map<string, [number, number][]>();
      for (const line of lines) {
        const [, start, end] = line.split(',');
        const position = /\\pos\([^)]*\)/.exec(line)![0];
        rows.set(position, [...(rows.get(position) ?? []), [seconds(start!), seconds(end!)]]);
      }
      for (const times of rows.values())
        times.forEach(([start, end], i) => {
          expect(end).toBeGreaterThan(start);
          expect(end).toBeLessThanOrEqual(4);
          if (i > 0) expect(start).toBeGreaterThanOrEqual(times[i - 1]![1]);
        });
    }
  });

  it('«destacado» enciende solo la palabra que suena; «karaoke», todas las dichas, en mayúsculas', () => {
    const gold = /\{\\c&H4AB0DA&\}([^{]*)\{\\c\}/g;
    const lit = (style: 'highlight' | 'karaoke' | 'clean') =>
      dialogues(buildAss(input({ style }))).map((line) =>
        [...line.matchAll(gold)].map((m) => m[1]),
      );
    expect(lit('clean').flat()).toEqual([]);
    expect(lit('highlight').every((list) => list.length <= 1)).toBe(true);
    expect(lit('highlight').flat()).toEqual(expect.arrayContaining(['Hola', 'gente,', 'prueba.']));
    expect(lit('karaoke').some((list) => list.length > 1)).toBe(true);
    expect(lit('karaoke').flat()).toContain('GENTE,');
  });

  it('el texto no puede colar órdenes de ASS', () => {
    const cue = {
      ...input().cues[0]!,
      lines: [[{ text: '{\\pos(0,0)}hola\\N', start: 10, end: 11 }]],
    };
    const [line] = dialogues(buildAss(input({ style: 'clean' }, { cues: [cue as never] })));
    expect(line).toContain('\\{/pos(0,0)\\}hola/N');
  });

  it('el gancho dura 3 s, o lo que dure el clip si es más corto', () => {
    const ends = (clip: typeof range) =>
      dialogues(buildAss(input({}, { cues: [], range: clip, hookText: 'Mira esto' }))).map((line) =>
        seconds(line.split(',')[2]!),
      );
    expect(ends(range)).toEqual([3, 3]); // la caja y una línea
    expect(ends({ start: 10, end: 12 })).toEqual([2, 2]);
  });

  it('parte el texto en líneas que caben, incluso una palabra larguísima', () => {
    const measure = (text: string) => text.length;
    expect(wrapText('uno dos tres cuatro', 8, measure)).toEqual(['uno dos', 'tres', 'cuatro']);
    expect(wrapText('a supercalifragilistico', 8, measure).every((l) => l.length <= 8)).toBe(true);
    expect(wrapText('a supercalifragilistico', 8, measure).join('')).toBe('asupercalifragilistico');
  });
});

describe('argumentos de ffmpeg', () => {
  const spec = (patch: Partial<RenderSpec> = {}): RenderSpec => ({
    mode: 'precise',
    range: { start: 12.34, end: 27.34 },
    crop: { mode: 'center', x: 0.5, ratio: '9:16' },
    picture: { width: 1920, height: 1080 },
    fps: 30,
    width: 1080,
    ...patch,
  });
  const paths = { input: '/in', output: '/out.mp4', fonts: '/fonts', subtitles: '/s.ass' };
  const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

  it('salta al inicio antes de abrir el archivo, y corta la duración justa', () => {
    const args = renderArgs(spec(), paths);
    expect(args.indexOf('-ss')).toBeLessThan(args.indexOf('-i'));
    expect(after(args, '-ss')).toBe('12.34');
    expect(after(args, '-t')).toBe('15');
    expect(after(args, '-c:v')).toBe('libx264');
    expect(after(args, '-map_metadata')).toBe('-1'); // sin la ubicación de un video de celular
    expect(args.at(-1)).toBe('/out.mp4');
  });

  it('el modo rápido copia sin filtros ni recodificar', () => {
    const args = renderArgs(spec({ mode: 'fast' }), paths);
    expect(after(args, '-c')).toBe('copy');
    expect(args.join(' ')).not.toMatch(/filter|libx264|ass=/);
  });

  it('las medidas de salida son pares en todos los formatos', () => {
    for (const ratio of ['9:16', '1:1', '4:5'] as const)
      for (const width of [1080, 720] as const) {
        const size = outputSize(ratio, width);
        expect(size.width).toBe(width);
        expect(size.height % 2).toBe(0);
      }
    expect(outputSize('9:16', 720)).toEqual({ width: 720, height: 1280 });
  });

  it('recorta en fracciones de la imagen y no deforma', () => {
    const filter = videoFilter(spec());
    expect(filter).toContain('crop=w=iw*0.316406:h=ih*1:x=iw*0.341797:y=ih*0');
    expect(filter).toContain('scale=1080:1920');
    expect(filter).not.toContain('ass=');
    expect(videoFilter(spec({ fps: 29.97 }))).toContain('fps=30000/1001');
  });

  it('«ver todo el video» pone la imagen entera sobre un fondo desenfocado', () => {
    const filter = videoFilter(spec({ crop: { mode: 'contain', x: 0.5, ratio: '9:16' } }), {
      file: '/s.ass',
      fonts: '/fonts',
    });
    expect(filter).toContain('gblur');
    expect(filter).toContain('scale=1080:608');
    expect(filter.indexOf('overlay')).toBeLessThan(filter.indexOf('ass='));
  });
});
