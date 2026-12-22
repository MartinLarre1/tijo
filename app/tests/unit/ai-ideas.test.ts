import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { generateIdeas } from '../../src/core/ideas';
import { PROVIDERS, type ProviderId } from '../../src/core/settings';
import { createAnthropic } from '../../src/providers/llm/anthropic';
import { createGemini } from '../../src/providers/llm/gemini';
import { createGroq } from '../../src/providers/llm/groq';
import { createOpenAi } from '../../src/providers/llm/openai';
import { parseTranscript } from '../../src/core/transcript-parse';
import type { IdeaProgress, IdeaRequest } from '../../src/providers/ideas/types';
import {
  fitCandidate,
  ideaTexts,
  parseIdeas,
  parseRanking,
} from '../../src/providers/ideas/ai-response';
import { createAiIdeas, estimateAi, planIdeaBlocks } from '../../src/providers/ideas/ai';
import { IDEAS_SCHEMA, RANKING_SCHEMA } from '../../src/providers/ideas/prompts';
import { LlmError } from '../../src/providers/llm/errors';
import type { LlmClient, LlmRequest } from '../../src/providers/llm/types';
import { AI_PROVIDERS } from '../../src/providers/models';
import type { Transcript } from '../../src/core/types';
import { flattenWords, splitSentences } from '../../src/core/sentences';
import { makeIdea, newProjectInput, sentencesFrom, transcriptFrom } from '../helpers/builders';

// 10 palabras por frase a 2.5 palabras/s: cada frase dura unos 4 s (más 0.4 s de pausa).
const phrase = (n: number) => `La frase número ${n} cuenta algo útil sobre grabar videos.`;
const talk = (count: number): Transcript =>
  transcriptFrom(Array.from({ length: count }, (_, n) => phrase(n)));
const sentencesOf = (t: Transcript) => splitSentences(flattenWords(t));

const idea = (first: number, last: number, extra: Record<string, unknown> = {}) => ({
  first,
  last,
  title: `Título ${first}`,
  hook: 'inventado',
  why: ['Abre fuerte', 'Deja un consejo'],
  tags: ['Video'],
  score: 80,
  ...extra,
});
const answer = (...ideas: unknown[]) => JSON.stringify({ ideas });

function fakeClient(reply: (request: LlmRequest, call: number) => string | Error) {
  const requests: LlmRequest[] = [];
  const client: LlmClient = {
    complete(request) {
      requests.push(request);
      const value = reply(request, requests.length - 1);
      return value instanceof Error ? Promise.reject(value) : Promise.resolve(value);
    },
    check: () => Promise.resolve(),
  };
  return { client, requests };
}
const input = (transcript: Transcript, extra: Partial<IdeaRequest> = {}): IdeaRequest => ({
  projectId: 'p1',
  transcript,
  settings: { ...newProjectInput().settings, mode: 'ai', minLen: 20, maxLen: 60 },
  keep: [],
  count: 5,
  maxIdeas: 100,
  ...extra,
});
const RANGE = { minLen: 20, maxLen: 60 };

describe('validar la respuesta del modelo', () => {
  it('acepta el JSON pedido, también envuelto en ```json', () => {
    expect(parseIdeas(answer(idea(0, 6)))).toHaveLength(1);
    expect(parseIdeas('```json\n' + answer(idea(0, 6)) + '\n```')).toHaveLength(1);
    expect(parseIdeas('{"ideas":[]}')).toEqual([]);
  });

  it.each([
    ['texto suelto', 'Claro, aquí van las ideas:'],
    ['cortado', '{"ideas":[{"first":1,'],
    ['otra forma', '{"clips":[]}'],
    ['una lista', '[]'],
    ['todas mal', answer({ first: '1', last: 2 })],
  ])('rechaza: %s', (_name, text) => expect(parseIdeas(text)).toBeNull());

  it('salta una idea mal hecha sin perder las demás, y acota el puntaje', () => {
    const parsed = parseIdeas(
      answer(idea(0, 6, { score: 400 }), { first: 1.5 }, idea(8, 14, { score: -3 })),
    );
    expect(parsed?.map((item) => item.score)).toEqual([100, 0]);
  });

  it('valida la segunda pasada', () => {
    expect(parseRanking('{"ranking":[{"id":0,"duplicateOf":null,"score":90}]}')).toHaveLength(1);
    expect(parseRanking('{"ranking":[{"id":"0"}]}')).toBeNull();
  });

  it('los esquemas cumplen lo que exigen los modos estrictos', () => {
    const visit = (node: unknown): void => {
      if (typeof node !== 'object' || node === null) return;
      const schema = node as Record<string, unknown>;
      if (schema.type === 'object') {
        expect(schema.additionalProperties).toBe(false);
        expect(schema.required).toEqual(Object.keys(schema.properties as object));
      }
      Object.values(schema).forEach(visit);
    };
    visit(IDEAS_SCHEMA.schema);
    visit(RANKING_SCHEMA.schema);
  });
});

describe('tiempos: nunca los del modelo', () => {
  const sentences = sentencesFrom(Array.from({ length: 30 }, (_, n) => phrase(n)));
  const fit = (first: number, last: number) =>
    fitCandidate({ first, last }, sentences, 'es', RANGE);

  it('los calcula con las palabras reales de las frases citadas', () => {
    const candidate = fit(3, 9);
    expect(candidate?.start).toBe(sentences[3]?.start);
    expect(candidate?.end).toBe(sentences[9]?.end);
  });

  it('ajusta la duración a la pedida, por frases enteras', () => {
    for (const [first, last] of [
      [0, 29],
      [5, 5],
      [29, 29],
      [0, 0],
      [10, 25],
    ] as const) {
      const candidate = fit(first, last);
      const duration = (candidate?.end ?? 0) - (candidate?.start ?? 0);
      expect(duration).toBeGreaterThanOrEqual(20);
      expect(duration).toBeLessThanOrEqual(60);
      expect(sentences.some((s) => s.start === candidate?.start)).toBe(true);
      expect(sentences.some((s) => s.end === candidate?.end)).toBe(true);
    }
  });

  it('descarta frases que no existen o al revés', () => {
    expect(fit(28, 30)).toBeNull();
    expect(fit(-1, 5)).toBeNull();
    expect(fit(9, 3)).toBeNull();
  });

  it('el gancho tiene que ser literal; si no, es la primera frase. "@" no se cuela como código', () => {
    const candidate = fit(3, 9);
    if (!candidate) throw new Error('sin candidato');
    const raw = {
      ...idea(3, 9),
      title: '  @hook.question  ',
      why: ['@number', '@number', ' '],
      tags: ['@Tag'],
    };
    expect(ideaTexts(raw, candidate)).toEqual({
      title: 'hook.question',
      hook: phrase(3),
      why: ['number'],
      tags: ['tag'],
    });
    expect(ideaTexts({ ...raw, hook: 'la frase NÚMERO 3' }, candidate).hook).toBe(
      'la frase NÚMERO 3',
    );
    expect(ideaTexts({ ...raw, title: ' ' }, candidate).title).not.toBe('');
  });
});

// Reconstrucción de un caso reportado: la IA citó desde la respuesta y el Short arrancaba sin la pregunta.
describe('el clip no arranca en la respuesta: incluye la pregunta anterior', () => {
  const parsed = parseTranscript(
    readFileSync(resolve(import.meta.dirname, '../fixtures/polling-rate.srt'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('el fixture no se pudo leer');
  const transcript = parsed.transcript;
  const sentences = sentencesOf(transcript);
  const QUESTION = 'Para qué sirve el Polling Rate';
  const TITLE = 'Qué es el Polling Rate del mouse';

  it('con la respuesta de Gemini que cortaba la pregunta, el Short empieza en ella', async () => {
    expect(sentences[2]?.text).toBe(QUESTION);
    const { client } = fakeClient(() =>
      answer(idea(3, 7, { title: TITLE, hook: 'Básicamente es cuántas veces por segundo' })),
    );
    const [only] = await createAiIdeas({ client, blockMinutes: 12 }).generate(input(transcript));
    expect(only?.start).toBe(sentences[2]?.start);
    expect(only?.end).toBe(sentences[7]?.end);
    expect(only?.hook).toBe(QUESTION);
    expect(only?.title).toBe(TITLE);
  });

  const talkFrom = (lines: readonly string[]) => sentencesFrom(lines, { gap: 1 });
  const filler = (n: number) => `El mouse número ${n} tiene botones cómodos y buen cable.`;
  const fitted = (lines: readonly string[], first: number, title = TITLE, maxLen = 60) => {
    const all = talkFrom(lines);
    const candidate = fitCandidate({ first, last: all.length - 1, title }, all, 'es', {
      minLen: 10,
      maxLen,
    });
    return candidate?.sentences[0]?.text;
  };
  const rest = [filler(1), filler(2), filler(3)];

  it.each([
    'En cuál mouse se nota esto.',
    'Básicamente es la frecuencia de reporte.',
    'Eso es lo que manda el mouse.',
  ])('"%s" es una respuesta: suma la frase anterior si habla de lo mismo', (opening) => {
    const before = 'Hoy toca explicar el Polling Rate.';
    expect(fitted([filler(0), before, opening, ...rest], 2)).toBe(before);
  });

  it('una pregunta anterior sobre el tema del título también se suma', () => {
    const question = '¿Qué es el polling rate?';
    expect(fitted([filler(0), question, 'El mouse reporta su posición.', ...rest], 2)).toBe(
      question,
    );
  });

  it.each([
    ['habla de otra cosa', 'Primero limpia bien la mesa.', 'Básicamente es la frecuencia.'],
    ['no es pregunta ni el clip responde', 'El Polling Rate va en hercios.', 'El mouse reporta.'],
  ])('no suma nada si la frase anterior %s', (_name, before, opening) => {
    expect(fitted([filler(0), before, opening, ...rest], 2)).toBe(opening);
  });

  // "En cual..." o "El cual..." sin tilde no se sostienen solos: aunque la frase anterior haya quedado mal
  // transcrita y no comparta ninguna palabra con el título, hace falta.
  it.each([
    'En cual básicamente es la frecuencia.',
    'El cual manda la posición del mouse.',
    'Y lo cual se nota al jugar.',
  ])('"%s" continúa la frase anterior, hable como hable el título', (opening) => {
    const before = 'Vamos ahora con el Poderate.';
    expect(fitted([filler(0), before, opening, ...rest], 2)).toBe(before);
  });

  it.each(['¿En cuál se nota más?', 'Básicamente es la frecuencia.', 'Cual es mejor para jugar.'])(
    '"%s" no suma una frase que habla de otra cosa',
    (opening) => {
      expect(fitted([filler(0), 'Primero limpia bien la mesa.', opening, ...rest], 2)).toBe(
        opening,
      );
    },
  );

  const providers = {
    anthropic: {
      create: createAnthropic,
      reply: (text: string) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] }),
    },
    openai: {
      create: createOpenAi,
      reply: (text: string) => ({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
      }),
    },
    gemini: {
      create: createGemini,
      reply: (text: string) => ({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
      }),
    },
    groq: {
      create: createGroq,
      reply: (text: string) => ({
        choices: [{ finish_reason: 'stop', message: { content: text } }],
      }),
    },
  } satisfies Record<ProviderId, unknown>;

  it.each(PROVIDERS)(
    'vale igual con %s: pide la pregunta y el clip empieza en ella',
    async (id) => {
      const fetchFn = vi.fn<typeof fetch>(() =>
        Promise.resolve(Response.json(providers[id].reply(answer(idea(3, 7, { title: TITLE }))))),
      );
      const client = providers[id].create({
        apiKey: 'clave-de-mentira',
        model: AI_PROVIDERS[id].models[0].id,
        maxOutputTokens: AI_PROVIDERS[id].maxOutputTokens,
        fetchFn,
      });
      const [only] = await createAiIdeas({ client, blockMinutes: 12 }).generate(input(transcript));
      expect(only?.hook).toBe(QUESTION);
      expect(fetchFn.mock.calls[0]?.[1]?.body).toContain('Pregunta y respuesta');
    },
  );

  it('la primera frase del video no tiene anterior', () => {
    const opening = 'Básicamente es el Polling Rate.';
    expect(fitted([opening, ...rest], 0)).toBe(opening);
  });

  it('si la pregunta no entra en la duración máxima, se queda el tramo citado', () => {
    const question = `¿Para qué sirve el Polling Rate ${'y todo lo demás '.repeat(6)}?`;
    const opening = 'Básicamente es la frecuencia de reporte.';
    expect(fitted([question, opening, filler(1), filler(2)], 1, TITLE, 14)).toBe(opening);
  });

  it('no suma la pregunta si para hacerle lugar se pierde buena parte de la respuesta', () => {
    const question = `¿Para qué sirve el Polling Rate ${'y todo lo demás '.repeat(6)}?`;
    const opening = 'Básicamente es la frecuencia de reporte.';
    // Con 16 s entran la pregunta y la primera frase de la respuesta, pero no las dos que siguen.
    expect(fitted([question, opening, filler(1), filler(2)], 1, TITLE, 16)).toBe(opening);
  });

  it('"¿En cuál...?" con signos también cuenta como respuesta', () => {
    const before = 'Hoy toca explicar el Polling Rate.';
    expect(fitted([filler(0), before, '¿En cuál mouse se nota esto?', ...rest], 2)).toBe(before);
  });

  it('si el clip ya abre con su propia pregunta, no lo reemplaza por la anterior', () => {
    const opening = '¿Cuál conviene usar para jugar?';
    expect(fitted([filler(0), '¿Qué es el Polling Rate?', opening, ...rest], 2)).toBe(opening);
  });

  it('sin IA, el mismo video también propone empezar en la pregunta', () => {
    let n = 0;
    const ideas = generateIdeas(transcript, {
      projectId: 'p1',
      minLen: 20,
      maxLen: 60,
      style: 'auto',
      count: 'auto',
      maxIdeas: 100,
      makeId: () => `i${++n}`,
    });
    expect(ideas.map((item) => item.hook)).toContain(QUESTION);
  });
});

describe('createAiIdeas', () => {
  it('un video corto: una sola petición, con frases numeradas y sin nada que no sea texto', async () => {
    const { client, requests } = fakeClient(() => answer(idea(0, 6), idea(10, 16, { score: 95 })));
    const progress: IdeaProgress[] = [];
    const ideas = await createAiIdeas({ client, blockMinutes: 12 }).generate(
      input(talk(40), { onProgress: (p) => progress.push(p) }),
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.messages[0]?.content).toContain('[0|0] La frase número 0');
    expect(ideas).toHaveLength(2);
    expect(ideas[0]).toMatchObject({
      projectId: 'p1',
      origin: 'ai',
      status: 'new',
      title: 'Título 0',
      suggestedTitle: 'Título 0',
      hook: phrase(0),
      why: ['Abre fuerte', 'Deja un consejo'],
      tags: ['video'],
    });
    expect(progress.at(-1)).toEqual({ fraction: 1, stage: 'done' });
  });

  it('mezcla el puntaje: 60% de la IA y 40% de las reglas', async () => {
    const run = async (score: number) => {
      const { client } = fakeClient(() => answer(idea(0, 6, { score })));
      const [only] = await createAiIdeas({ client, blockMinutes: 12 }).generate(input(talk(40)));
      return only?.score ?? 0;
    };
    expect((await run(100)) - (await run(0))).toBe(60);
  });

  it('no devuelve ideas solapadas entre sí ni con las que se conservan', async () => {
    const transcript = talk(60);
    const kept = sentencesOf(transcript);
    const keep = [makeIdea('p1', 1, { start: kept[0]?.start, end: kept[7]?.end })];
    const { client, requests } = fakeClient(() =>
      answer(idea(0, 7), idea(20, 26), idea(21, 27, { score: 99 })),
    );
    const ideas = await createAiIdeas({ client, blockMinutes: 12 }).generate(
      input(transcript, { keep }),
    );
    expect(ideas.map((item) => item.title)).toEqual(['Título 21']);
    expect(requests[0]?.messages[0]?.content).toContain('ya tienen idea, elige otras: 0-7.');
  });

  it('un JSON malo se pide UNA vez más, con la corrección', async () => {
    const { client, requests } = fakeClient((_r, call) => (call === 0 ? 'uy' : answer(idea(0, 6))));
    const ideas = await createAiIdeas({ client, blockMinutes: 12 }).generate(input(talk(40)));
    expect(ideas).toHaveLength(1);
    expect(requests[1]?.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);

    const twice = fakeClient(() => 'uy');
    await expect(
      createAiIdeas({ client: twice.client, blockMinutes: 12 }).generate(input(talk(40))),
    ).rejects.toMatchObject({ kind: 'invalid' });
    expect(twice.requests).toHaveLength(2);
  });

  // 30 min de charla -> 3 bloques de 10 min y la pasada que compara.
  const long = talk(410);
  const isRanking = (request: LlmRequest) => request.schema.name === RANKING_SCHEMA.name;
  const firstOf = (request: LlmRequest) =>
    Number(/\[(\d+)\|/.exec(request.messages[0]?.content ?? '')?.[1]);

  it('un video largo va por bloques y una segunda pasada repuntúa y quita repetidas', async () => {
    const { client, requests } = fakeClient((request) => {
      if (!isRanking(request)) return answer(idea(firstOf(request) + 20, firstOf(request) + 26));
      return JSON.stringify({
        ranking: [
          { id: 0, duplicateOf: null, score: 100 },
          { id: 1, duplicateOf: 0, score: 50 },
          { id: 2, duplicateOf: 2, score: 0 },
        ],
      });
    });
    const ideas = await createAiIdeas({ client, blockMinutes: 10 }).generate(input(long));
    expect(requests).toHaveLength(4);
    expect(requests.filter(isRanking)).toHaveLength(1);
    expect(ideas).toHaveLength(2);
    expect(ideas.map((item) => item.scoreBreakdown?.ai).sort()).toEqual([0, 1]);
  });

  it('A repetida de B y B de A: no se borran las dos', async () => {
    const { client } = fakeClient((request) =>
      isRanking(request)
        ? JSON.stringify({
            ranking: [
              { id: 0, duplicateOf: 1, score: 9 },
              { id: 1, duplicateOf: 0, score: 9 },
            ],
          })
        : answer(idea(firstOf(request) + 20, firstOf(request) + 26)),
    );
    const ideas = await createAiIdeas({ client, blockMinutes: 10 }).generate(input(long));
    expect(ideas).toHaveLength(3);
  });

  it('si un bloque o la comparación fallan, entrega lo que hay y avisa', async () => {
    const onPartial = vi.fn();
    const { client, requests } = fakeClient((request, call) =>
      isRanking(request) || call === 0
        ? new LlmError('refusal')
        : answer(idea(firstOf(request) + 20, firstOf(request) + 26)),
    );
    const ideas = await createAiIdeas({ client, blockMinutes: 10, onPartial }).generate(
      input(long),
    );
    expect(requests).toHaveLength(4);
    expect(ideas).toHaveLength(2);
    expect(onPartial).toHaveBeenCalledTimes(1);
  });

  it('con un fallo de cuenta deja de insistir; cancelar no se confunde con un fallo', async () => {
    const auth = fakeClient(() => new LlmError('auth'));
    await expect(
      createAiIdeas({ client: auth.client, blockMinutes: 10 }).generate(input(long)),
    ).rejects.toMatchObject({ kind: 'auth' });
    expect(auth.requests).toHaveLength(1);
    const abort = fakeClient(() => new DOMException('Cancelado', 'AbortError'));
    await expect(
      createAiIdeas({ client: abort.client, blockMinutes: 10 }).generate(input(long)),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('ignora frases que no estaban en el bloque enviado', async () => {
    const { client } = fakeClient((request) => (isRanking(request) ? '{}' : answer(idea(1, 7))));
    const ideas = await createAiIdeas({ client, blockMinutes: 10 }).generate(input(long));
    expect(ideas).toHaveLength(1);
  });
});

describe('bloques y costo', () => {
  it('los bloques cubren todas las frases y se solapan', () => {
    const sentences = sentencesOf(talk(410));
    const blocks = planIdeaBlocks(sentences, 10, 60);
    expect(new Set(blocks.flat().map((s) => s.index)).size).toBe(sentences.length);
    expect(blocks[0]?.at(-1)?.index).toBeGreaterThan(blocks[1]?.[0]?.index ?? Infinity);
  });

  it('estima el costo y crece con el largo', () => {
    const target = { provider: 'anthropic', model: AI_PROVIDERS.anthropic.models[0] } as const;
    const short = estimateAi(input(talk(40)), target);
    const large = estimateAi(input(talk(410)), target);
    expect(short.requests).toBe(1);
    expect(short.cost).toBeGreaterThan(0);
    expect(large.requests).toBeGreaterThan(1);
    expect(large.cost).toBeGreaterThan(short.cost);
  });

  it('en Groq una petición cabe en 8000 tokens por minuto, con la salida reservada', () => {
    // Habla rápida: 3.3 palabras por segundo durante una hora.
    const fast = transcriptFrom(
      Array.from({ length: 1150 }, (_, n) => phrase(n)),
      { wps: 3.3, gap: 0.1 },
    );
    const target = { provider: 'groq', model: AI_PROVIDERS.groq.models[0] } as const;
    const { requests, inputTokens } = estimateAi(input(fast), target);
    expect(inputTokens / requests + AI_PROVIDERS.groq.maxOutputTokens).toBeLessThan(8000);
  });
});
