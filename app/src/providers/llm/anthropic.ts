// Anthropic (Claude), API Messages. `anthropic-dangerous-direct-browser-access` es la cabecera oficial para llamar
// desde el navegador: "dangerous" porque expondría la clave de quien publica el sitio; aquí es la de cada persona.

import { z } from '@/core/zod';
import { AI_PROVIDERS } from '../models';
import { LlmError } from './errors';
import { requestJson } from './http';
import type { LlmFactory } from './types';

const responseSchema = z.object({
  stop_reason: z.string().nullable(),
  content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })),
});

export const createAnthropic: LlmFactory = ({ model, maxOutputTokens, ...http }) => {
  const { origin } = AI_PROVIDERS.anthropic;
  const headers = {
    'x-api-key': http.apiKey,
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  return {
    async complete({ system, messages, schema, signal, onWait }) {
      const raw = await requestJson(
        `${origin}/v1/messages`,
        {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify({
            model,
            max_tokens: maxOutputTokens,
            system,
            messages,
            output_config: {
              effort: 'medium',
              format: { type: 'json_schema', schema: schema.schema },
            },
          }),
        },
        { ...http, signal, onWait },
      );
      const parsed = responseSchema.safeParse(raw);
      if (!parsed.success) throw new LlmError('invalid', 'Respuesta con otra forma');
      const { stop_reason: stop, content } = parsed.data;
      if (stop === 'refusal') throw new LlmError('refusal');
      if (stop !== 'end_turn') throw new LlmError('invalid', `stop_reason: ${stop}`);
      return content
        .filter((block) => block.type === 'text')
        .map((block) => block.text ?? '')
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
