// Las APIs de Whisper devuelven las palabras con tiempo SIN puntuación ("hola", "que", "tal") y el texto con ella
// ("Hola. ¿Qué tal?"). Tijo necesita las dos cosas: sin puntuación no sabe dónde termina una frase.

import type { TimedWord } from './transcript-merge';

const bare = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** Cuántas palabras del texto se miran hacia adelante para reencontrarse tras una diferencia. */
const LOOKAHEAD = 6;

/** Pone a cada palabra con tiempo la forma que tiene en el texto. Las que no se encuentran quedan como venían. */
export function restorePunctuation(words: readonly TimedWord[], text: string): TimedWord[] {
  const tokens = text.split(/\s+/).filter((token) => bare(token) !== '');
  let next = 0;
  return words.flatMap((word) => {
    const key = bare(word.text);
    if (key === '' || !Number.isFinite(word.start) || !Number.isFinite(word.end)) return [];
    const timed = { start: word.start, end: Math.max(word.end, word.start + 0.02) };
    for (let i = next; i < Math.min(tokens.length, next + LOOKAHEAD); i += 1) {
      const token = tokens[i] ?? '';
      if (bare(token) === key) {
        next = i + 1;
        return [{ text: token, ...timed }];
      }
    }
    return [{ text: word.text.trim(), ...timed }];
  });
}

/** Idiomas que reconoce Whisper. */
const CODES = (
  'en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ' +
  'ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ka be tg sd ' +
  'gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su yue'
).split(' ');

let byName: Map<string, string> | undefined;

/** Las APIs responden el idioma con su nombre en inglés ("spanish"); algunas, con el código. null si no se reconoce. */
export function languageCode(name: string | undefined): string | null {
  const key = name?.trim().toLowerCase() ?? '';
  if (CODES.includes(key)) return key;
  if (!byName) {
    const names = new Intl.DisplayNames(['en'], { type: 'language' });
    byName = new Map(CODES.map((code) => [(names.of(code) ?? code).toLowerCase(), code]));
    byName.set('castilian', 'es');
  }
  return byName.get(key) ?? null;
}
