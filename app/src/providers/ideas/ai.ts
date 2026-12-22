// Ideas con un modelo de IA, igual para todos los proveedores: lo que cambia es el `LlmClient`.
//
// Map-reduce: (1) se piden ideas por bloques de varios minutos; (2) si hubo más de un bloque, una segunda pasada
// compara todas entre sí, las vuelve a puntuar y marca repetidas. Los bloques comparten el largo de un clip para no
// perder las ideas que caen en la unión. Solo se envía TEXTO.

import { clipRange } from '@/core/clip';
import { newId } from '@/core/id';
import { resolveLanguage, scoreContextFor, targetCount } from '@/core/ideas';
import { scoreCandidate } from '@/core/score';
import { selectNonOverlapping, type Candidate } from '@/core/segment';
import { flattenWords, splitSentences, type Sentence } from '@/core/sentences';
import type { Idea } from '@/core/types';
import { LlmError, type LlmErrorKind } from '../llm/errors';
import type { LlmClient, LlmMessage, LlmRequest } from '../llm/types';
import { AI_PROVIDERS, type AiModel, type AiTarget } from '../models';
import { fitCandidate, ideaTexts, parseIdeas, parseRanking, type RawIdea } from './ai-response';
import {
  CORRECTION,
  IDEAS_SCHEMA,
  IDEAS_SYSTEM,
  RANKING_SCHEMA,
  RANKING_SYSTEM,
  ideasPrompt,
  rankingPrompt,
} from './prompts';
import type { IdeaProvider, IdeaRequest } from './types';

/** Cuánto pesa la opinión de la IA en el puntaje final; el resto son las reglas locales (core/score.ts). */
export const AI_WEIGHT = 0.6;
/** Tope de candidatos de la segunda pasada, para que la petición no crezca sin límite. */
const MAX_RANKED = 80;
/** Con estos fallos vale la pena probar el bloque siguiente; con los demás (clave, saldo, red...) no. */
const SKIPPABLE: readonly LlmErrorKind[] = ['invalid', 'refusal'];

type PlanInput = Pick<
  IdeaRequest,
  'transcript' | 'settings' | 'keep' | 'count' | 'sensitivityLevel' | 'maxIdeas'
>;

/** Reparte las frases en bloques de `minutes`, con un solape del largo de un clip. */
export function planIdeaBlocks(
  sentences: readonly Sentence[],
  minutes: number,
  overlapSeconds: number,
): Sentence[][] {
  const size = minutes * 60;
  const total = sentences.at(-1)?.end ?? 0;
  // Un resto chico se suma al último bloque en vez de gastar otra petición.
  const count = Math.max(1, Math.ceil(total / size - 0.25));
  return Array.from({ length: count }, (_, i) => {
    const to = i === count - 1 ? Infinity : (i + 1) * size + overlapSeconds;
    return sentences.filter((s) => s.start >= i * size && s.end <= to);
  }).filter((block) => block.length > 0);
}

function planRequests(input: PlanInput, blockMinutes: number) {
  const { transcript, settings, keep } = input;
  const sentences = splitSentences(flattenWords(transcript));
  const limit = targetCount(transcript.duration, input);
  const blocks = planIdeaBlocks(sentences, blockMinutes, settings.maxLen);
  // Se pide de más en cada bloque: después se descartan solapes y repetidas.
  const perBlock = Math.min(15, Math.ceil((limit / Math.max(1, blocks.length)) * 1.4) + 1);
  const prompts = blocks.map((block) => {
    const from = block[0]?.index ?? 0;
    const to = block.at(-1)?.index ?? 0;
    const taken = keep.map(clipRange).flatMap((range) => {
      const inside = block.filter((s) => s.end > range.start && s.start < range.end);
      return inside.length > 0 ? [`${inside[0]?.index}-${inside.at(-1)?.index}`] : [];
    });
    return {
      from,
      to,
      prompt: ideasPrompt({
        lines: block.map((s) => `[${s.index}|${Math.round(s.start)}] ${s.text}`).join('\n'),
        count: perBlock,
        minLen: settings.minLen,
        maxLen: settings.maxLen,
        style: settings.style,
        taken,
      }),
    };
  });
  return { sentences, limit, perBlock, prompts };
}

export type AiEstimate = {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** Dólares, a precio de pago (en una capa gratuita puede ser 0). */
  cost: number;
};

const tokens = (text: string) => Math.ceil(text.length / 4);
const costOf = (model: AiModel, input: number, output: number) =>
  (input * model.inputPrice + output * model.outputPrice) / 1_000_000;

/** Lo que costaría, ANTES de enviar nada. Aproximado: caracteres/4, y una salida típica por idea. */
export function estimateAi(
  input: PlanInput,
  target: Pick<AiTarget, 'provider' | 'model'>,
): AiEstimate {
  const { prompts, perBlock } = planRequests(input, AI_PROVIDERS[target.provider].blockMinutes);
  let inputTokens = 0;
  let outputTokens = 0;
  for (const { prompt } of prompts) {
    inputTokens += tokens(IDEAS_SYSTEM) + tokens(prompt);
    outputTokens += perBlock * 160 + 800;
  }
  if (prompts.length > 1) {
    const items = Math.min(MAX_RANKED, perBlock * prompts.length);
    inputTokens += tokens(RANKING_SYSTEM) + items * 45;
    outputTokens += items * 25 + 800;
  }
  return {
    requests: prompts.length + (prompts.length > 1 ? 1 : 0),
    inputTokens,
    outputTokens,
    cost: costOf(target.model, inputTokens, outputTokens),
  };
}

/** Desde aquí se pide confirmar antes de enviar; por debajo solo se muestra el costo. */
export const isLargeRequest = (estimate: AiEstimate) =>
  estimate.cost >= 0.1 || estimate.inputTokens >= 60_000;

type Found = { raw: RawIdea; candidate: Candidate; start: number; end: number; score: number };

export type AiIdeasOptions = {
  client: LlmClient;
  blockMinutes: number;
  /** Algo salió mal pero hay ideas igual (un bloque falló, o no se pudo hacer la segunda pasada). */
  onPartial?: (error: LlmError) => void;
};

export function createAiIdeas({ client, blockMinutes, onPartial }: AiIdeasOptions): IdeaProvider {
  return {
    id: 'ai',
    async generate(request: IdeaRequest): Promise<Idea[]> {
      const { transcript, settings, signal, onProgress } = request;
      onProgress?.({ fraction: 0.05, stage: 'segmenting' });
      const { sentences, limit, prompts } = planRequests(request, blockMinutes);
      if (sentences.reduce((n, s) => n + s.words.length, 0) < 5) {
        onProgress?.({ fraction: 1, stage: 'done' });
        return [];
      }
      const lang = resolveLanguage(transcript);
      const context = scoreContextFor(sentences, lang, {
        style: settings.style,
        energy: request.energy,
      });

      /** Pide un JSON y, si no se puede usar, lo pide UNA vez más explicando el problema. */
      async function ask<T>(
        base: Pick<LlmRequest, 'system' | 'schema'>,
        prompt: string,
        parse: (text: string) => T | null,
        progress: { fraction: number; stage: 'asking' | 'ranking' },
      ): Promise<T> {
        let messages: LlmMessage[] = [{ role: 'user', content: prompt }];
        for (let attempt = 0; ; attempt += 1) {
          onProgress?.(progress);
          let answer = '';
          try {
            answer = await client.complete({
              ...base,
              messages,
              signal,
              onWait: (waitSeconds) => onProgress?.({ ...progress, waitSeconds }),
            });
            const value = parse(answer);
            if (value !== null) return value;
          } catch (error) {
            if (!(error instanceof LlmError) || error.kind !== 'invalid' || attempt > 0)
              throw error;
          }
          if (attempt > 0) throw new LlmError('invalid', 'JSON no válido dos veces seguidas');
          messages = answer
            ? [
                { role: 'user', content: prompt },
                { role: 'assistant', content: answer },
                { role: 'user', content: CORRECTION },
              ]
            : [{ role: 'user', content: `${prompt}\n\n${CORRECTION}` }];
        }
      }

      // ---- 1. Ideas por bloque ----
      const found: Found[] = [];
      let failure: LlmError | null = null;
      for (const [i, block] of prompts.entries()) {
        try {
          const answers = await ask(
            { system: IDEAS_SYSTEM, schema: IDEAS_SCHEMA },
            block.prompt,
            parseIdeas,
            { fraction: 0.1 + 0.75 * (i / prompts.length), stage: 'asking' },
          );
          for (const raw of answers) {
            if (raw.first < block.from || raw.last > block.to) continue; // frases que no se le enviaron
            const candidate = fitCandidate(raw, sentences, lang, settings);
            if (candidate)
              found.push({
                raw,
                candidate,
                start: candidate.start,
                end: candidate.end,
                score: raw.score,
              });
          }
        } catch (error) {
          if (!(error instanceof LlmError)) throw error;
          failure = error;
          if (!SKIPPABLE.includes(error.kind)) break;
        }
      }
      if (found.length === 0)
        throw failure ?? new LlmError('invalid', 'Ninguna idea citaba frases que se puedan usar');

      // ---- 2. Comparar entre sí las de todos los bloques ----
      const reserved = request.keep.map(clipRange);
      let pool = selectNonOverlapping(found, MAX_RANKED, reserved);
      if (prompts.length > 1 && pool.length > 1 && (!failure || SKIPPABLE.includes(failure.kind))) {
        try {
          const items = pool.map((item, id) => ({
            id,
            title: item.raw.title.slice(0, 120),
            hook: (item.candidate.sentences[0]?.text ?? '').slice(0, 120),
            score: item.score,
          }));
          const ranking = await ask(
            { system: RANKING_SYSTEM, schema: RANKING_SCHEMA },
            rankingPrompt(items, settings.style),
            parseRanking,
            { fraction: 0.87, stage: 'ranking' },
          );
          const byId = new Map(ranking.map((entry) => [entry.id, entry]));
          // Una repetida solo se quita si la "buena" existe y se queda (si no, A→B y B→A borrarían las dos).
          const isDuplicate = (id: number) => {
            const other = byId.get(id)?.duplicateOf ?? null;
            if (other === null || other === id || !pool[other]) return false;
            return (byId.get(other)?.duplicateOf ?? null) === null;
          };
          pool = pool.flatMap((item, id) =>
            isDuplicate(id) ? [] : [{ ...item, score: byId.get(id)?.score ?? item.score }],
          );
        } catch (error) {
          if (!(error instanceof LlmError)) throw error;
          failure = error; // las ideas ya están (y pagadas): se quedan con el puntaje de su bloque
        }
      }
      if (failure) onPartial?.(failure);

      // ---- 3. Puntaje final (IA + reglas) y elección ----
      onProgress?.({ fraction: 0.95, stage: 'selecting' });
      const mixed = pool.map((item) => {
        const local = scoreCandidate(item.candidate, context);
        return {
          ...item,
          local,
          score: Math.round(AI_WEIGHT * item.score + (1 - AI_WEIGHT) * local.score),
          ai: item.score,
        };
      });
      const ideas = selectNonOverlapping(mixed, limit, reserved)
        .sort((a, b) => a.start - b.start)
        .map((item): Idea => {
          const texts = ideaTexts(item.raw, item.candidate);
          return {
            id: newId(),
            projectId: request.projectId,
            start: item.start,
            end: item.end,
            ...texts,
            why: texts.why.length > 0 ? texts.why : item.local.reasons,
            suggestedTitle: texts.title,
            score: item.score,
            scoreBreakdown: { ...item.local.breakdown, ai: item.ai / 100 },
            status: 'new',
            origin: 'ai',
          };
        });
      onProgress?.({ fraction: 1, stage: 'done' });
      return ideas;
    },
  };
}
