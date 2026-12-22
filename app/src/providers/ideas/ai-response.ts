// Valida lo que devuelve el modelo y lo convierte en candidatos reales. Puro.
// NUNCA se confía en el modelo: los tiempos salen de las frases citadas (que caen en límites de palabra), la
// duración se ajusta a la pedida, y lo que cita frases que no existen se descarta.

import { z } from '@/core/zod';
import {
  bare,
  fold,
  isContentWord,
  isQuestion,
  startsLikeAnswer,
  startsWithRelative,
  type Lang,
} from '@/core/language';
import { makeTitle } from '@/core/ideas';
import {
  MIN_USEFUL_SECONDS,
  makeCandidate,
  type Candidate,
  type LengthRange,
} from '@/core/segment';
import type { Sentence } from '@/core/sentences';

const clampScore = (value: number) => Math.min(100, Math.max(0, Math.round(value)));

const rawIdeaSchema = z.object({
  first: z.number().int(),
  last: z.number().int(),
  title: z.string(),
  hook: z.string(),
  why: z.array(z.string()),
  tags: z.array(z.string()),
  score: z.number().transform(clampScore),
});
export type RawIdea = z.infer<typeof rawIdeaSchema>;

const rankingSchema = z.object({
  ranking: z.array(
    z.object({
      id: z.number().int(),
      duplicateOf: z.number().int().nullable(),
      score: z.number().transform(clampScore),
    }),
  ),
});
export type Ranking = z.infer<typeof rankingSchema>['ranking'];

function parseJson(text: string): unknown {
  // Algún modelo envuelve el JSON en ```json ... ``` aunque se le pida que no.
  const clean = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  try {
    return JSON.parse(clean) as unknown;
  } catch {
    return undefined;
  }
}

/** null = no se puede usar (hay que pedirla otra vez). Una idea suelta mal hecha se salta sin perder las demás. */
export function parseIdeas(text: string): RawIdea[] | null {
  const root = z.object({ ideas: z.array(z.unknown()) }).safeParse(parseJson(text));
  if (!root.success) return null;
  const ideas = root.data.ideas.flatMap((item) => rawIdeaSchema.safeParse(item).data ?? []);
  return ideas.length === 0 && root.data.ideas.length > 0 ? null : ideas;
}

export function parseRanking(text: string): Ranking | null {
  return rankingSchema.safeParse(parseJson(text)).data?.ranking ?? null;
}

const contentWords = (lang: Lang, text: string) =>
  text
    .split(/\s+/)
    .filter((word) => isContentWord(lang, word))
    .map(bare);

/**
 * ¿El tramo arranca en la respuesta y la frase de antes es lo que la plantea? Un relativo colgado ("En cual...") la
 * necesita siempre. En los demás casos, esa frase tiene que hablar de lo mismo que el título (que la transcripción
 * puede no escribir igual), y ser una pregunta o el tramo empezar como quien responde.
 */
function needsPrevious(
  first: number,
  title: string,
  sentences: readonly Sentence[],
  lang: Lang,
): boolean {
  const opening = sentences[first]?.text;
  const previous = sentences[first - 1]?.text;
  if (opening === undefined || previous === undefined) return false;
  if (startsWithRelative(opening)) return true;
  // Un tramo que ya abre con su propia pregunta tiene gancho: no se le cambia por la pregunta de antes.
  const answers = startsLikeAnswer(opening) || (isQuestion(previous) && !isQuestion(opening));
  if (!answers) return false;
  const topic = new Set(contentWords(lang, title));
  return contentWords(lang, previous).some((word) => topic.has(word));
}

/**
 * El tramo citado, ajustado a la duración pedida. Si el modelo arrancó en la respuesta, se suma la frase anterior como
 * gancho, salvo que para hacerle lugar haya que recortar más de una frase del final o dejarlo cortado. null si no
 * hay forma.
 */
export function fitCandidate(
  raw: Pick<RawIdea, 'first' | 'last'> & Partial<Pick<RawIdea, 'title'>>,
  sentences: readonly Sentence[],
  lang: Lang,
  range: LengthRange,
): Candidate | null {
  const cited = fitRange(raw, sentences, lang, range);
  if (!needsPrevious(raw.first, raw.title ?? '', sentences, lang)) return cited;
  const led = fitRange({ first: raw.first - 1, last: raw.last }, sentences, lang, range);
  if (!led || led.last < raw.first) return cited;
  if (cited && (led.last < cited.last - 1 || (led.endsCut && !cited.endsCut))) return cited;
  return led;
}

/**
 * Si se pasa de largo, se recorta por el final; si se queda corto, se alarga hacia adelante y luego hacia atrás,
 * siempre por frases enteras.
 */
function fitRange(
  raw: Pick<RawIdea, 'first' | 'last'>,
  sentences: readonly Sentence[],
  lang: Lang,
  range: LengthRange,
): Candidate | null {
  let { first, last } = raw;
  if (first < 0 || last < first || last >= sentences.length) return null;
  const length = (from: number, to: number) =>
    (sentences[to]?.end ?? Infinity) - (sentences[from]?.start ?? 0);

  while (last > first && length(first, last) > range.maxLen) last -= 1;
  while (length(first, last) < range.minLen) {
    if (last + 1 < sentences.length && length(first, last + 1) <= range.maxLen) last += 1;
    else if (first > 0 && length(first - 1, last) <= range.maxLen) first -= 1;
    else break;
  }
  const duration = length(first, last);
  if (duration > range.maxLen) return null;
  // Igual que en el modo por reglas: un video más corto que el mínimo se ofrece entero.
  const whole = first === 0 && last === sentences.length - 1 && duration >= MIN_USEFUL_SECONDS;
  if (duration < range.minLen && !whole) return null;
  return makeCandidate(sentences, first, last, lang);
}

const words = (text: string) =>
  fold(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// Un texto que empieza por "@" se leería como un código de razón o etiqueta (ver core/reasons.ts).
const cleanText = (text: string, max: number) =>
  text.replace(/\s+/g, ' ').trim().replace(/^@+/, '').slice(0, max);
const cleanList = (list: readonly string[], items: number, max: number) =>
  [...new Set(list.map((item) => cleanText(item, max)).filter(Boolean))].slice(0, items);

/** Los textos de la idea, limpios. El gancho se cita como dicho en el video: si no es literal, va la primera frase. */
export function ideaTexts(raw: RawIdea, candidate: Candidate) {
  const opening = candidate.sentences[0]?.text ?? '';
  const spoken = words(candidate.sentences.map((sentence) => sentence.text).join(' '));
  const hook = cleanText(raw.hook, 300);
  const literal = words(hook) !== '' && spoken.startsWith(words(hook));
  return {
    title: cleanText(raw.title, 120) || makeTitle(opening),
    hook: literal ? hook : opening,
    why: cleanList(raw.why, 3, 240),
    tags: cleanList(raw.tags, 3, 40).map((tag) => tag.toLowerCase()),
  };
}
