// OpenAI, API Responses. `store: false`: por defecto OpenAI guarda cada respuesta en la cuenta.

import { z } from '@/core/zod';
import { AI_PROVIDERS } from '../models';
import { LlmError } from './errors';
import { requestJson } from './http';
import type { LlmFactory } from './types';

const responseSchema = z.object({
  status: z.string(),
  incomplete_details: z.object({ reason: z.string().optional() }).nullish(),
  output: z.array(
    z.looseObject({
      type: z.string(),
      content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })).nullish(),
    }),
  ),
});

export const createOpenAi: LlmFactory = ({ model, maxOutputTokens, ...http }) => {
  const { origin } = AI_PROVIDERS.openai;
  const headers = { authorization: `Bearer ${http.apiKey}` };
  return {
    async complete({ system, messages, schema, signal, onWait }) {
      const raw = await requestJson(
        `${origin}/v1/responses`,
        {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify({
            model,
            store: false,
            max_output_tokens: maxOutputTokens,
            reasoning: { effort: 'low' },
            input: [{ role: 'system', content: system }, ...messages],
            text: {
              format: {
                type: 'json_schema',
                name: schema.name,
                strict: true,
                schema: schema.schema,
              },
            },
          }),
        },
        { ...http, signal, onWait },
      );
      const parsed = responseSchema.safeParse(raw);
      if (!parsed.success) throw new LlmError('invalid', 'Respuesta con otra forma');
      const { status, incomplete_details: incomplete, output } = parsed.data;
      const parts = output.flatMap((item) => (item.type === 'message' ? (item.content ?? []) : []));
      if (parts.some((part) => part.type === 'refusal') || incomplete?.reason === 'content_filter')
        throw new LlmError('refusal');
      if (status !== 'completed')
        throw new LlmError('invalid', `status: ${status} ${incomplete?.reason ?? ''}`);
      return parts
        .filter((part) => part.type === 'output_text')
        .map((part) => part.text ?? '')
        .join('');
    },
    async check({ signal } = {}) {
      await requestJson(
        `${origin}/v1/models/${encodeURIComponent(model)}`,
        { headers },
        { ...http, signal },
      );
    },
  };
};
