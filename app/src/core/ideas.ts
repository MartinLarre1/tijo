// Genera ideas de Short a partir de una transcripción, solo con reglas (sin IA ni red).
// Pasos: oraciones -> candidatos (ventanas) -> puntaje por criterios -> elegir los mejores sin solapes.

import { clipWords, type ClipRange } from './clip';
import { isFavorite } from './idea-actions';
import type { RangeDescription } from './idea-copies';
import { detectLanguage, type Lang } from './language';
import {
  DEFAULT_SCORE_CONFIG,
  referenceSpeechRate,
  scoreCandidate,
  styleConfig,
  type ScoreConfig,
  type ScoreContext,
  type ScoredCandidate,
} from './score';
import {
  buildCandidates,
  makeCandidate,
  overlapRatio,
  selectNonOverlapping,
  type Candidate,
} from './segment';
import { flattenWords, splitSentences, type Sentence } from './sentences';
import type { Idea, IdeaStyle, Transcript } from './types';

export type IdeasOptions = {
  projectId: string;
  minLen: number;
  maxLen: number;
  style: IdeaStyle;
  /** Cantidad aproximada pedida, o 'auto' (unas 18 por hora de video, entre 4 y 30). */
  count: number | 'auto';
  /** Nivel de sensibilidad 0-4 (ver `sensitivityFactor`). 2 = sin cambio. */
  sensitivityLevel?: number;
  /** Tope de ideas del plan (ver `getLimits().maxIdeasPerProject`). */
  maxIdeas: number;
  makeId: () => string;
  /** Energía relativa (0-1) del audio, si se conoce (Fase 4). */
  energy?: (start: number, end: number) => number | null;
  /** Tramos que ya tienen idea: no se generan ideas que se solapen con ellos. */
  exclude?: readonly { start: number; end: number }[];
  scoreConfig?: ScoreConfig;
};

/** "Menos ideas muy buenas" <-> "más ideas": multiplica la cantidad base. */
const SENSITIVITY_FACTORS = [0.5, 0.75, 1, 1.5, 2] as const;
export const SENSITIVITY_LEVELS = SENSITIVITY_FACTORS.length;
export const DEFAULT_SENSITIVITY_LEVEL = 2;

export function sensitivityFactor(level: number): number {
  const index = Math.min(SENSITIVITY_FACTORS.length - 1, Math.max(0, Math.round(level)));
  return SENSITIVITY_FACTORS[index] ?? 1;
}

/** Unas 18 ideas por hora de video, entre 4 y 30. */
export function autoCount(durationSeconds: number): number {
  return Math.min(30, Math.max(4, Math.round((durationSeconds / 3600) * 18)));
}

export function targetCount(
  durationSeconds: number,
  options: Pick<IdeasOptions, 'count' | 'sensitivityLevel' | 'maxIdeas'>,
): number {
  const base = options.count === 'auto' ? autoCount(durationSeconds) : options.count;
  const factor = sensitivityFactor(options.sensitivityLevel ?? DEFAULT_SENSITIVITY_LEVEL);
  return Math.min(options.maxIdeas, Math.max(1, Math.round(base * factor)));
}

const LEADING_FILLER =
  /^(y|e|o|u|pero|entonces|porque|pues|así|además|también|bueno|and|but|so|then|well)[,\s]+/i;

/** Título sugerido a partir de la primera frase: sin muletillas iniciales, máximo ~70 caracteres. */
export function makeTitle(sentence: string): string {
  let text = sentence.trim();
  for (let i = 0; i < 2; i += 1) {
    const stripped = text.replace(LEADING_FILLER, '');
    if (stripped === text || stripped.split(/\s+/).length < 3) break;
    text = stripped;
  }
  text = text.replace(/\s+/g, ' ').replace(/[.,;:!…]+$/, '');
  text = text.charAt(0).toUpperCase() + text.slice(1);
  if (text.length <= 70) return text;
  const cut = text.slice(0, 70);
  return `${cut.slice(0, Math.max(30, cut.lastIndexOf(' ')))}…`;
}

export function resolveLanguage(transcript: Transcript): Lang {
  if (transcript.language === 'es' || transcript.language === 'en') return transcript.language;
  return detectLanguage(transcript.segments.map((s) => s.text).join(' '));
}

/**
 * Lo que se calcula antes de puntuar: los candidatos y el contexto de puntaje. Se separa en tres pasos
 * (`planIdeas`, puntuar, `finishIdeas`) para que quien lo ejecute en pantalla pueda puntuar por tandas,
 * ceder el hilo entre una y otra y permitir cancelar. `generateIdeas` los junta para el uso síncrono.
 */
export type IdeaPlan = {
  candidates: Candidate[];
  context: ScoreContext;
  limit: number;
  reserved: readonly { start: number; end: number }[];
  options: IdeasOptions;
};

/** Con qué se puntúa: idioma, ritmo de habla de referencia, energía y pesos del estilo. */
export function scoreContextFor(
  sentences: readonly Sentence[],
  lang: Lang,
  options: Pick<IdeasOptions, 'style' | 'energy' | 'scoreConfig'>,
): ScoreContext {
  return {
    lang,
    referenceRate: referenceSpeechRate(sentences),
    energy: options.energy,
    config: styleConfig(options.style, options.scoreConfig ?? DEFAULT_SCORE_CONFIG),
  };
}

/** Devuelve null si la transcripción es demasiado corta para tener ideas. */
export function planIdeas(transcript: Transcript, options: IdeasOptions): IdeaPlan | null {
  const words = flattenWords(transcript);
  if (words.length < 5) return null;

  const sentences = splitSentences(words);
  const lang = resolveLanguage(transcript);
  const context = scoreContextFor(sentences, lang, options);

  const reserved = options.exclude ?? [];
  const candidates = buildCandidates(sentences, lang, {
    minLen: options.minLen,
    maxLen: options.maxLen,
  }).filter((candidate) => !reserved.some((range) => overlapRatio(candidate, range) > 0.5));

  return {
    candidates,
    context,
    limit: targetCount(transcript.duration, options),
    reserved,
    options,
  };
}

/** Elige los mejores candidatos ya puntuados, sin solapes, y los convierte en ideas ordenadas por aparición. */
export function finishIdeas(plan: IdeaPlan, scored: readonly ScoredCandidate[]): Idea[] {
  return selectNonOverlapping(scored, plan.limit, plan.reserved)
    .sort((a, b) => a.start - b.start)
    .map((item): Idea => {
      const hookSentence = item.candidate.sentences[0]?.text ?? '';
      return {
        id: plan.options.makeId(),
        projectId: plan.options.projectId,
        start: item.start,
        end: item.end,
        title: makeTitle(hookSentence),
        hook: hookSentence,
        why: item.reasons,
        tags: item.tags,
        score: item.score,
        scoreBreakdown: item.breakdown,
        status: 'new',
        origin: 'heuristic',
      };
    });
}

export function generateIdeas(transcript: Transcript, options: IdeasOptions): Idea[] {
  const plan = planIdeas(transcript, options);
  if (!plan) return [];
  return finishIdeas(
    plan,
    plan.candidates.map((candidate) => scoreCandidate(candidate, plan.context)),
  );
}

/**
 * Título, gancho, puntaje y razones de un tramo cualquiera, con los mismos criterios que las ideas automáticas. Lo
 * usa el editor al dividir una idea: la segunda parte es contenido nuevo y no puede heredar el puntaje de la primera.
 */
export function describeRange(
  transcript: Transcript,
  range: ClipRange,
  options: Pick<IdeasOptions, 'style' | 'energy'>,
): RangeDescription {
  const words = flattenWords(transcript);
  const lang = resolveLanguage(transcript);
  const { first, last } = clipWords(words, range);
  const sentences = splitSentences(words.slice(first, last + 1));
  const candidate = makeCandidate(sentences, 0, sentences.length - 1, lang);
  if (!candidate) return { title: '', hook: '', why: [], tags: [], score: 0 };

  // Las pausas reales alrededor del tramo, no las de un texto que empieza y termina ahí.
  const before = words[first - 1];
  const after = words[last + 1];
  const scored = scoreCandidate(
    {
      ...candidate,
      pauseBefore: before ? candidate.start - before.end : Infinity,
      pauseAfter: after ? after.start - candidate.end : Infinity,
    },
    scoreContextFor(splitSentences(words), lang, options),
  );
  const hook = sentences[0]?.text ?? '';
  return {
    title: makeTitle(hook),
    hook,
    why: scored.reasons,
    tags: scored.tags,
    score: scored.score,
    scoreBreakdown: scored.breakdown,
  };
}

/**
 * ¿Es una idea automática que nadie tocó? Solo esas se reemplazan al volver a analizar. Se considera tocada
 * si es favorita, está elegida o descartada, tiene ediciones de clip, o la persona cambió su título (se nota
 * porque ya no es el que propuso la IA o, sin IA, el que sale del gancho; si algún día cambia `makeTitle`, la
 * idea se conserva).
 */
export function isUntouched(idea: Idea): boolean {
  return (
    idea.origin !== 'manual' &&
    idea.status === 'new' &&
    !isFavorite(idea) &&
    !idea.edits &&
    idea.title === (idea.suggestedTitle ?? makeTitle(idea.hook))
  );
}
