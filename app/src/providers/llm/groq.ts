// Groq, API compatible con Chat Completions. Los modelos `gpt-oss` admiten esquemas estrictos.

import { z } from '@/core/zod';
import { AI_PROVIDERS } from '../models';
import { LlmError } from './errors';
import { requestJson } from './http';
import type { LlmFactory } from './types';

const responseSchema = z.object({
  choices: z
    .array(
      z.looseObject({
        finish_reason: z.string().nullish(),
        message: z.looseObject({ content: z.string().nullish() }),
      }),
    )
    .min(1),
});

export const createGroq: LlmFactory = ({ model, maxOutputTokens, ...http }) => {
  const { origin } = AI_PROVIDERS.groq;
  const headers = { authorization: `Bearer ${http.apiKey}` };
  return {
    async complete({ system, messages, schema, signal, onWait }) {
      const raw = await requestJson(
        `${origin}/openai/v1/chat/completions`,
        {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify({
            model,
            max_completion_tokens: maxOutputTokens,
            reasoning_effort: 'low',
            messages: [{ role: 'system', content: system }, ...messages],
            response_format: {
              type: 'json_schema',
              json_schema: { name: schema.name, strict: true, schema: schema.schema },
            },
          }),
        },
        { ...http, signal, onWait },
      );
      const choice = responseSchema.safeParse(raw).data?.choices[0];
      if (!choice) throw new LlmError('invalid', 'Respuesta con otra forma');
      if (choice.finish_reason !== 'stop')
        throw new LlmError('invalid', `finish_reason: ${choice.finish_reason ?? '?'}`);
      return choice.message.content ?? '';
    },
    async check({ signal } = {}) {
      // El id lleva una barra ("openai/gpt-oss-120b") que forma parte de la ruta: no se codifica.
      await requestJson(`${origin}/openai/v1/models/${model}`, { headers }, { ...http, signal });
    },
  };
};
