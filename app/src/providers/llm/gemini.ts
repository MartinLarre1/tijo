// Google Gemini, `generateContent`. Google ya recomienda la API Interactions, pero esa GUARDA lo enviado por
// defecto (hasta 55 días); `generateContent` sigue soportada del todo y no guarda la conversación.

import { z } from '@/core/zod';
import { AI_PROVIDERS } from '../models';
import { LlmError } from './errors';
import { requestJson } from './http';
import type { LlmFactory } from './types';

const responseSchema = z.object({
  promptFeedback: z.looseObject({ blockReason: z.string().optional() }).optional(),
  candidates: z
    .array(
      z.looseObject({
        finishReason: z.string().optional(),
        content: z
          .looseObject({
            parts: z
              .array(
                z.looseObject({ text: z.string().optional(), thought: z.boolean().optional() }),
              )
              .optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

const REFUSALS = ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII'];

export const createGemini: LlmFactory = ({ model, maxOutputTokens, ...http }) => {
  const { origin } = AI_PROVIDERS.gemini;
  const headers = { 'x-goog-api-key': http.apiKey };
  const url = `${origin}/v1beta/models/${encodeURIComponent(model)}`;
  return {
    async complete({ system, messages, schema, signal, onWait }) {
      const raw = await requestJson(
        `${url}:generateContent`,
        {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: messages.map(({ role, content }) => ({
              role: role === 'assistant' ? 'model' : 'user',
              parts: [{ text: content }],
            })),
            generationConfig: {
              maxOutputTokens,
              responseMimeType: 'application/json',
              responseJsonSchema: schema.schema,
              thinkingConfig: { thinkingLevel: 'LOW' },
            },
          }),
        },
        { ...http, signal, onWait },
      );
      const parsed = responseSchema.safeParse(raw);
      if (!parsed.success) throw new LlmError('invalid', 'Respuesta con otra forma');
      const candidate = parsed.data.candidates?.[0];
      const reason = candidate?.finishReason ?? '';
      if (parsed.data.promptFeedback?.blockReason || REFUSALS.includes(reason))
        throw new LlmError('refusal', parsed.data.promptFeedback?.blockReason ?? reason);
      if (!candidate || reason !== 'STOP')
        throw new LlmError('invalid', `finishReason: ${reason || '?'}`);
      return (candidate.content?.parts ?? [])
        .filter((part) => !part.thought)
        .map((part) => part.text ?? '')
        .join('');
    },
    async check({ signal } = {}) {
      await requestJson(url, { headers }, { ...http, signal });
    },
  };
};
