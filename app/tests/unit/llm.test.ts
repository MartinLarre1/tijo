import { describe, expect, it, vi } from 'vitest';
import { PROVIDERS, normalizeSettings, type ProviderId } from '../../src/core/settings';
import { createAnthropic } from '../../src/providers/llm/anthropic';
import { LlmError } from '../../src/providers/llm/errors';
import { createGemini } from '../../src/providers/llm/gemini';
import { createGroq } from '../../src/providers/llm/groq';
import { classify, redact, requestJson, retryHint } from '../../src/providers/llm/http';
import { createOpenAi } from '../../src/providers/llm/openai';
import type { LlmFactory } from '../../src/providers/llm/types';
import { AI_PROVIDERS, aiTarget, modelFor } from '../../src/providers/models';

const KEY = 'sk-clave-secreta-123';
const FACTORIES: Record<ProviderId, LlmFactory> = {
  anthropic: createAnthropic,
  openai: createOpenAi,
  gemini: createGemini,
  groq: createGroq,
};
const OK: Record<ProviderId, unknown> = {
  anthropic: {
    stop_reason: 'end_turn',
    content: [
      { type: 'thinking', thinking: '' },
      { type: 'text', text: '{"x":1}' },
    ],
  },
  openai: {
    status: 'completed',
    incomplete_details: null,
    output: [
      { type: 'reasoning', summary: [] },
      { type: 'message', content: [{ type: 'output_text', text: '{"x":1}' }] },
    ],
  },
  gemini: {
    candidates: [
      {
        finishReason: 'STOP',
        content: { parts: [{ text: 'pienso', thought: true }, { text: '{"x":1}' }] },
      },
    ],
  },
  groq: { choices: [{ finish_reason: 'stop', message: { content: '{"x":1}' } }] },
};
const REFUSED: Record<Exclude<ProviderId, 'groq'>, unknown> = {
  anthropic: { stop_reason: 'refusal', content: [] },
  openai: {
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }],
  },
  gemini: { promptFeedback: { blockReason: 'SAFETY' } },
};
const CUT: Record<ProviderId, unknown> = {
  anthropic: { stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"x"' }] },
  openai: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] },
  gemini: { candidates: [{ finishReason: 'MAX_TOKENS', content: {} }] },
  groq: { choices: [{ finish_reason: 'length', message: { content: '{"x"' } }] },
};

const request = {
  system: 'SISTEMA',
  messages: [
    { role: 'user' as const, content: 'uno' },
    { role: 'assistant' as const, content: 'dos' },
    { role: 'user' as const, content: 'tres' },
  ],
  schema: { name: 'demo', schema: { type: 'object', properties: {} } },
};

function client(provider: ProviderId, ...answers: (() => Response)[]) {
  let call = 0;
  const fetchFn = vi.fn<typeof fetch>(() => {
    const answer = answers[Math.min(call++, answers.length - 1)];
    return Promise.resolve(answer?.() ?? new Response('', { status: 500 }));
  });
  const sleep = vi.fn(() => Promise.resolve());
  const llm = FACTORIES[provider]({
    apiKey: KEY,
    model: 'modelo/x',
    maxOutputTokens: 1000,
    fetchFn,
    sleep,
  });
  return { llm, fetchFn, sleep };
}
const kindOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: unknown) => (error instanceof LlmError ? error.kind : String(error)),
  );

describe.each(PROVIDERS)('cliente de %s', (provider) => {
  it('manda el esquema y devuelve el texto, con la clave solo en una cabecera', async () => {
    const { llm, fetchFn } = client(provider, () => Response.json(OK[provider]));
    expect(await llm.complete(request)).toBe('{"x":1}');
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect((url as string).startsWith(`${AI_PROVIDERS[provider].origin}/`)).toBe(true);
    expect(url as string).not.toContain(KEY);
    expect(JSON.stringify(init?.headers)).toContain(KEY);
    const body = init?.body as string;
    expect(body).not.toContain(KEY);
    for (const text of ['SISTEMA', 'uno', 'dos', 'tres', '"type":"object"'])
      expect(body).toContain(text);
    // La página está aislada y no debe mandar cookies ni la dirección del proyecto.
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
  });

  it('una respuesta cortada o con otra forma es "invalid"', async () => {
    expect(
      await kindOf(client(provider, () => Response.json(CUT[provider])).llm.complete(request)),
    ).toBe('invalid');
    expect(
      await kindOf(client(provider, () => Response.json({ otra: 1 })).llm.complete(request)),
    ).toBe('invalid');
  });

  it('la prueba de conexión es un GET que no genera nada', async () => {
    const { llm, fetchFn } = client(provider, () => Response.json({}));
    await llm.check();
    expect(fetchFn.mock.calls[0]?.[1]?.method).toBeUndefined();
    expect(fetchFn.mock.calls[0]?.[0] as string).toContain('/models/');
  });
});

it.each(['anthropic', 'openai', 'gemini'] as const)('%s: una negativa es "refusal"', async (id) => {
  expect(await kindOf(client(id, () => Response.json(REFUSED[id])).llm.complete(request))).toBe(
    'refusal',
  );
});

describe('errores y reintentos', () => {
  it('clasifica los códigos de cada proveedor', () => {
    expect(classify(401, '')).toBe('auth');
    // Gemini contesta 400 (no 401) a una clave mala: visto con una petición real.
    expect(classify(400, '{"reason": "API_KEY_INVALID"}')).toBe('auth');
    expect(classify(400, 'Your credit balance is too low')).toBe('billing');
    expect(classify(429, '{"code":"insufficient_quota"}')).toBe('billing');
    expect(classify(429, 'check your plan and billing details')).toBe('rateLimit');
    expect(classify(403, '')).toBe('permission');
    expect(classify(404, '')).toBe('model');
    expect(classify(413, '')).toBe('tooLarge');
    expect(classify(529, '')).toBe('server');
    expect(classify(400, '')).toBe('badRequest');
  });

  it('lee cuánto esperar de la cabecera o del mensaje', () => {
    const none = new Headers();
    expect(retryHint(new Headers({ 'retry-after': '12' }), '')).toBe(12);
    expect(retryHint(none, 'Please try again in 7.5s.')).toBe(7.5);
    expect(retryHint(none, 'try again in 2m30s')).toBe(150);
    expect(retryHint(none, 'try again in 250ms')).toBe(0.25);
    expect(retryHint(none, '{"retryDelay": "17s"}')).toBe(17);
    expect(retryHint(none, 'nada')).toBeNull();
  });

  it('tras un 429 espera lo que le piden, avisa y sigue', async () => {
    const { llm, fetchFn, sleep } = client(
      'groq',
      () => new Response('', { status: 429, headers: { 'retry-after': '7' } }),
      () => Response.json(OK.groq),
    );
    const onWait = vi.fn();
    expect(await llm.complete({ ...request, onWait })).toBe('{"x":1}');
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(onWait).toHaveBeenCalledWith(8);
    expect(sleep).toHaveBeenCalledWith(7500, undefined);
  });

  it('no insiste si la espera es larga, si la clave es mala ni más de 4 veces', async () => {
    const long = client('groq', () => new Response('try again in 12m3s', { status: 429 }));
    expect(await kindOf(long.llm.complete(request))).toBe('rateLimit');
    expect(long.fetchFn).toHaveBeenCalledTimes(1);
    const bad = client('openai', () => new Response('', { status: 401 }));
    expect(await kindOf(bad.llm.complete(request))).toBe('auth');
    expect(bad.fetchFn).toHaveBeenCalledTimes(1);
    const down = client('anthropic', () => new Response('', { status: 503 }));
    expect(await kindOf(down.llm.complete(request))).toBe('server');
    expect(down.fetchFn).toHaveBeenCalledTimes(4);
  });

  it('la clave nunca aparece en un error, ni entera ni a medias', async () => {
    const { llm } = client(
      'openai',
      () => new Response(`Bad key: ${KEY} (sk-cla***123)`, { status: 401 }),
    );
    const error = await llm.complete(request).catch((e: unknown) => e as LlmError);
    expect((error as LlmError).message).toContain('HTTP 401');
    expect((error as LlmError).message).not.toMatch(/sk-/);
    expect(redact('AIzaSyABC y gsk_9', '')).toBe('[clave] y [clave]');
  });

  it('cancelar mientras espera corta al momento con AbortError', async () => {
    const abort = new AbortController();
    const pending = requestJson(
      'https://x.test',
      {},
      {
        apiKey: KEY,
        signal: abort.signal,
        fetchFn: () => Promise.resolve(new Response('', { status: 429 })),
        onWait: () => queueMicrotask(() => abort.abort()),
      },
    );
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('modelos', () => {
  it('usa el modelo elegido y, si ya no existe, el primero', () => {
    const [first, second] = AI_PROVIDERS.groq.models;
    expect(modelFor('groq', { models: { groq: second?.id } })).toBe(second);
    expect(modelFor('groq', { models: { groq: 'retirado' } })).toBe(first);
  });
  it('sin proveedor o sin su clave no hay a quién pedirle', () => {
    expect(aiTarget(normalizeSettings({ apiKeys: { groq: 'x' } }))).toBeNull();
    expect(
      aiTarget(normalizeSettings({ ideasProvider: 'gemini', apiKeys: { groq: 'x' } })),
    ).toBeNull();
    expect(
      aiTarget(normalizeSettings({ ideasProvider: 'groq', apiKeys: { groq: 'x' } }))?.apiKey,
    ).toBe('x');
  });
});
