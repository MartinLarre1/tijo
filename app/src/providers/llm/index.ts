import type { ProviderId } from '@/core/settings';
import { AI_PROVIDERS, type AiTarget } from '../models';
import { createAnthropic } from './anthropic';
import { createGemini } from './gemini';
import { createGroq } from './groq';
import { createOpenAi } from './openai';
import type { LlmClient, LlmFactory } from './types';

const FACTORIES: Record<ProviderId, LlmFactory> = {
  anthropic: createAnthropic,
  openai: createOpenAi,
  gemini: createGemini,
  groq: createGroq,
};

export type CreateLlmClient = (target: AiTarget) => LlmClient;

export const createLlmClient: CreateLlmClient = ({ provider, model, apiKey }) =>
  FACTORIES[provider]({
    apiKey,
    model: model.id,
    maxOutputTokens: AI_PROVIDERS[provider].maxOutputTokens,
  });
