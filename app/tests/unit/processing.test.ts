import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { AudioReadError } from '../../src/audio/errors';
import type { OpenedMedia } from '../../src/audio/extract';
import type { TranscriptionEngine } from '../../src/core/types';
import type {
  PrepareOptions,
  RawWord,
  TranscribeOptions,
  TranscriptionProvider,
} from '../../src/providers/transcription/types';
import { LlmError } from '../../src/providers/llm/errors';
import { AbortedError } from '../../src/providers/transcription/types';
import {
  closeDb,
  createProject,
  exportProject,
  importProjectFile,
  getAudioMeta,
  getEnergyTrack,
  getProject,
  getStoredTranscript,
  listAsrBlocks,
  listIdeas,
  putAsrBlock,
} from '../../src/storage/db';
import {
  discardProcessing,
  getProcessingState,
  processProject as processProjectReal,
  type ProcessingDeps,
  type ProcessingOptions,
  type ProcessingProgress,
} from '../../src/storage/processing';
import { parseProjectFile } from '../../src/core/project-file';
import { newProjectInput } from '../helpers/builders';

/** Como `processProject`, con el idioma de respaldo de la interfaz en español salvo que la prueba diga otro. */
const processProject = (
  projectId: string,
  file: File | null,
  options: Omit<ProcessingOptions, 'fallbackLanguage'> & { fallbackLanguage?: string },
) => processProjectReal(projectId, file, { fallbackLanguage: 'es', ...options });

beforeEach(async () => {
  await closeDb();
  (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
});

const SIZE = 5000;
const DURATION = 650; // 3 bloques: 0-300, 300-600 y 600-650

const makeFile = (size = SIZE) => new File([new Uint8Array(size)], 'video.mp4');

async function makeProject(engine: TranscriptionEngine = 'local-base', language = 'auto') {
  const base = newProjectInput();
  return createProject({
    ...base,
    source: { ...base.source, size: SIZE, duration: 0 },
    settings: { ...base.settings, engine, language },
  });
}

// ---------- Dobles ----------

type MediaLog = { blocks: number[]; closed: number };

/** Un "video" cuyo audio de cada bloque vale (índice + 1) / 100: así el motor falso sabe qué bloque le llega. */
function fakeMedia(log: MediaLog, duration = DURATION, silent = false): OpenedMedia {
  return {
    info: {
      duration,
      audioCodec: 'aac',
      sampleRate: 48000,
      channels: 2,
      width: 640,
      height: 360,
      fps: 25,
    },
    readBlock(block) {
      log.blocks.push(block.index);
      const pcm = new Float32Array(Math.round((block.end - block.start) * 16000)).fill(
        silent ? (block.index + 1) / 10_000 : (block.index + 1) / 100, // en silencio: por debajo de -60 dBFS
      );
      const steps = Math.ceil((block.coreEnd - block.coreStart) / 0.1);
      // Tramos de 5 s que alternan entre fuerte y suave: así la energía distingue unos clips de otros.
      const energy = Float32Array.from({ length: steps }, (_, i) =>
        Math.floor(i / 50) % 2 === 0 ? -45 : -20,
      );
      return Promise.resolve({ pcm, energy });
    },
    close() {
      log.closed += 1;
    },
  };
}

const SPANISH = ['la', 'casa', 'es', 'muy', 'grande', 'y', 'el', 'perro', 'come', 'mucho'];

type ProviderOptions = {
  failOnBlock?: number;
  /** Qué idioma "oye" el doble (null = no logra decidir). Por defecto español. */
  detects?: string | null | ((call: number) => string | null);
  /** Un motor sin detección de idioma (como los remotos). */
  noDetection?: boolean;
  abortOnBlock?: { block: number; controller: AbortController };
  silent?: boolean;
};

class FakeProvider implements TranscriptionProvider {
  id = 'fake-whisper';
  transcribed: number[] = [];
  languages: (string | null)[] = [];
  detectedSamples: number[] = [];
  disposed = 0;
  prepared = 0;

  constructor(private readonly options: ProviderOptions = {}) {
    if (options.noDetection) this.detectLanguage = undefined;
  }

  detectLanguage?: (audio: Float32Array) => Promise<string | null> = (audio) => {
    const call = this.detectedSamples.length;
    this.detectedSamples.push(audio.length / 16000);
    const heard = this.options.detects;
    return Promise.resolve(
      typeof heard === 'function' ? heard(call) : heard === undefined ? 'es' : heard,
    );
  };

  prepare(options?: PrepareOptions) {
    this.prepared += 1;
    options?.onDownload?.({ loadedBytes: 1, totalBytes: 2, fraction: 0.5 });
    return Promise.resolve({ device: 'wasm' as const, threads: 4, isolated: true, loadMs: 1 });
  }

  transcribe(audio: Float32Array, options: TranscribeOptions): Promise<RawWord[]> {
    const first = audio[0] ?? 0;
    const index = first < 0.001 ? Math.round(first * 10_000) - 1 : Math.round(first * 100) - 1;
    this.transcribed.push(index);
    this.languages.push(options.language);
    if (index === this.options.failOnBlock) return Promise.reject(new Error('boom'));
    options.onProgress?.(0.5);
    const abort = this.options.abortOnBlock;
    if (abort && abort.block === index) abort.controller.abort();

    const blockStart = index === 0 ? 0 : index * 300 - 1;
    const words: RawWord[] = [];
    if (!this.options.silent) {
      for (let s = 0; s < Math.floor(audio.length / 16000); s += 1) {
        const absolute = blockStart + s;
        const word = SPANISH[absolute % SPANISH.length] ?? 'la';
        words.push({ text: (absolute + 1) % 10 === 0 ? `${word}.` : word, start: s, end: s + 0.5 });
      }
    }
    options.onProgress?.(1);
    return Promise.resolve(words);
  }

  dispose() {
    this.disposed += 1;
  }
}

function deps(
  log: MediaLog,
  provider: FakeProvider | null,
  duration = DURATION,
  silent = false,
): ProcessingDeps {
  return {
    openMedia: () => Promise.resolve(fakeMedia(log, duration, silent)),
    createProvider: () => provider,
    now: () => new Date('2026-12-21T12:00:00.000Z'),
  };
}

const newLog = (): MediaLog => ({ blocks: [], closed: 0 });

async function transcriptStarts(projectId: string): Promise<number[]> {
  const stored = await getStoredTranscript(projectId);
  return (stored?.parsed?.segments ?? []).flatMap((segment) =>
    segment.words.map((word) => word.start),
  );
}

// ---------- Pruebas ----------

describe('processProject: de principio a fin', () => {
  it('extrae el audio, transcribe, junta los bloques sin huecos ni repetidos y genera ideas', async () => {
    const project = await makeProject();
    const log = newLog();
    const provider = new FakeProvider();

    const outcome = await processProject(project.id, makeFile(), {
      deps: deps(log, provider),
      signal: new AbortController().signal,
    });

    expect(outcome.status).toBe('ok');
    if (outcome.status !== 'ok') return;
    expect(outcome.words).toBe(DURATION);
    expect(outcome.ideas).toBeGreaterThan(0);

    // Cada segundo del video aparece una sola vez, en orden: ni huecos ni palabras repetidas en los cortes.
    const starts = await transcriptStarts(project.id);
    expect(starts).toEqual(Array.from({ length: DURATION }, (_, i) => i));

    // Cada bloque guarda SOLO las palabras de su núcleo (no las del margen de 1 s que comparte con el vecino).
    const blocks = await listAsrBlocks(project.id);
    expect(blocks.map((block) => block.words.length)).toEqual([300, 300, 50]);
    for (const block of blocks) {
      for (const word of block.words) {
        const middle = (word.start + word.end) / 2;
        expect(middle).toBeGreaterThanOrEqual(block.coreStart);
        expect(middle).toBeLessThanOrEqual(block.coreEnd);
      }
    }

    const stored = await getStoredTranscript(project.id);
    expect(stored?.parsed).toMatchObject({
      language: 'es',
      duration: DURATION,
      provider: 'fake-whisper',
      createdAt: '2026-12-21T12:00:00.000Z',
    });
    expect(stored?.parsed?.wordTimings).toBeUndefined(); // los tiempos son exactos
    expect(stored?.raw).toBeUndefined(); // no hay SRT original

    expect((await getProject(project.id))?.stage).toBe('ideated');
    expect(await listIdeas(project.id)).toHaveLength(outcome.ideas);
    expect(log.blocks).toEqual([0, 1, 2]);
    expect(log.closed).toBeGreaterThan(0);
    expect(provider.disposed).toBe(1);
  });

  it('completa los datos del archivo que no se conocían al crear el proyecto (duración y fotogramas por segundo)', async () => {
    const project = await makeProject();
    expect(project.source.duration).toBe(0);
    await processProject(project.id, makeFile(), {
      deps: deps(newLog(), new FakeProvider()),
      signal: new AbortController().signal,
    });
    expect((await getProject(project.id))?.source).toMatchObject({ duration: DURATION, fps: 25 });
  });

  it('deja la energía del audio guardada y las ideas la usan en el puntaje', async () => {
    const project = await makeProject();
    await processProject(project.id, makeFile(), {
      deps: deps(newLog(), new FakeProvider()),
      signal: new AbortController().signal,
    });
    const track = await getEnergyTrack(project.id);
    expect(track?.db.length).toBeGreaterThanOrEqual(DURATION * 10);
    // La mezcla de fuerte y suave del doble produce valores en las dos alturas a lo largo de todo el video.
    expect(track?.db[0]).toBe(-45);
    expect(track?.db[60]).toBe(-20);
    expect(track?.db[3000]).toBe(-45);
    const ideas = await listIdeas(project.id);
    expect(ideas.some((idea) => idea.scoreBreakdown && 'energy' in idea.scoreBreakdown)).toBe(true);
  });

  it('informa las seis etapas en orden y cada avance dentro de su etapa va de 0 a 1 sin retroceder', async () => {
    const project = await makeProject();
    const events: ProcessingProgress[] = [];
    await processProject(project.id, makeFile(), {
      deps: deps(newLog(), new FakeProvider()),
      signal: new AbortController().signal,
      onProgress: (progress) => events.push(progress),
    });

    const order: string[] = [];
    for (const event of events) if (order.at(-1) !== event.stage) order.push(event.stage);
    expect(order).toEqual(['read', 'audio', 'transcribe', 'segment', 'score', 'done']);

    for (const stage of order) {
      const fractions = events.filter((e) => e.stage === stage).map((e) => e.fraction);
      for (const value of fractions) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
      expect(fractions).toEqual([...fractions].sort((a, b) => a - b));
    }
    expect(events.at(-1)).toMatchObject({ stage: 'done', fraction: 1 });
    expect(events.some((e) => e.download)).toBe(true);
    expect(events.some((e) => e.model?.device === 'wasm')).toBe(true);
    const lastAudio = events.filter((e) => e.audioSeconds).at(-1)?.audioSeconds;
    expect(lastAudio).toEqual({ done: DURATION, total: DURATION });
  });
});

describe('processProject: idioma', () => {
  const run = (
    project: { id: string },
    provider: FakeProvider,
    fallbackLanguage?: string,
    silent = false,
  ) =>
    processProject(project.id, makeFile(), {
      deps: deps(newLog(), provider, DURATION, silent),
      signal: new AbortController().signal,
      fallbackLanguage,
    });

  it('con "autodetectar" vota con una muestra de cada tramo del video (primero, medio y último), de hasta 30 s', async () => {
    const project = await makeProject('local-base', 'auto');
    const provider = new FakeProvider({ detects: 'pt' });
    await run(project, provider);
    expect(provider.detectedSamples).toHaveLength(3); // 3 bloques: 0, 1 y 2
    for (const seconds of provider.detectedSamples) {
      expect(seconds).toBeGreaterThan(0);
      expect(seconds).toBeLessThanOrEqual(30);
    }
    // El motor local asume inglés si no se le dice el idioma: nunca debe llegar un bloque sin idioma.
    expect(provider.languages).toEqual(['pt', 'pt', 'pt']);
    expect((await getStoredTranscript(project.id))?.parsed?.language).toBe('pt');
  });

  it('una muestra engañosa (una intro con música) no decide el idioma: gana el más votado', async () => {
    const project = await makeProject('local-base', 'auto');
    const provider = new FakeProvider({ detects: (call) => (call === 0 ? 'en' : 'es') });
    await run(project, provider);
    expect(provider.languages).toEqual(['es', 'es', 'es']);
  });

  it('con un empate gana el que apareció primero', async () => {
    const project = await makeProject('local-base', 'auto');
    const provider = new FakeProvider({ detects: (call) => (call === 0 ? 'fr' : 'de') });
    // 400 s son 2 bloques: se vota con 2 muestras, una de cada uno.
    await processProject(project.id, makeFile(), {
      deps: deps(newLog(), provider, 400),
      signal: new AbortController().signal,
      fallbackLanguage: 'es',
    });
    expect(provider.detectedSamples).toHaveLength(2);
    expect(provider.languages[0]).toBe('fr');
  });

  it('un video de un solo bloque vota con las 3 partes con más voz de ese bloque', async () => {
    const project = await makeProject('local-base', 'auto');
    const provider = new FakeProvider({ detects: 'it' });
    await processProject(project.id, makeFile(), {
      deps: deps(newLog(), provider, 200),
      signal: new AbortController().signal,
      fallbackLanguage: 'es',
    });
    expect(provider.detectedSamples).toHaveLength(3);
    expect(provider.languages).toEqual(['it']);
  });

  it('con un idioma elegido lo usa en todos los bloques y no pregunta nada', async () => {
    const project = await makeProject('local-base', 'en');
    const provider = new FakeProvider();
    await run(project, provider);
    expect(provider.detectedSamples).toEqual([]);
    expect(provider.languages).toEqual(['en', 'en', 'en']);
    expect((await getStoredTranscript(project.id))?.parsed?.language).toBe('en');
  });

  it('si el motor no logra decidir el idioma, usa el de la interfaz (no arriesga el inglés)', async () => {
    const project = await makeProject('local-base', 'auto');
    const provider = new FakeProvider({ detects: null });
    await run(project, provider, 'es');
    expect(provider.languages).toEqual(['es', 'es', 'es']);
  });

  it('un motor sin detección de idioma (como los remotos) también cae al idioma de la interfaz', async () => {
    const project = await makeProject('local-base', 'auto');
    const provider = new FakeProvider({ noDetection: true });
    await run(project, provider, 'en');
    expect(provider.languages).toEqual(['en', 'en', 'en']);
  });

  it('un audio que es solo silencio no se manda a detectar: se usa el idioma de respaldo', async () => {
    const project = await makeProject('local-base', 'auto');
    const provider = new FakeProvider();
    await run(project, provider, 'es', true);
    expect(provider.detectedSamples).toEqual([]);
    expect(provider.languages[0]).toBe('es');
  });

  it('al reanudar no vuelve a detectar: reutiliza el idioma que ya se usó en los bloques guardados', async () => {
    const project = await makeProject('local-base', 'auto');
    await expect(run(project, new FakeProvider({ detects: 'fr', failOnBlock: 1 }))).rejects.toThrow(
      'boom',
    );

    const second = new FakeProvider({ detects: 'de' });
    await run(project, second, 'es');
    expect(second.detectedSamples).toEqual([]);
    expect(second.languages).toEqual(['fr', 'fr']);
  });

  it('informa el idioma con el que se transcribe', async () => {
    const project = await makeProject('local-base', 'auto');
    const events: ProcessingProgress[] = [];
    await processProject(project.id, makeFile(), {
      deps: deps(newLog(), new FakeProvider({ detects: 'es' })),
      signal: new AbortController().signal,
      onProgress: (event) => events.push(event),
    });
    expect(events.find((event) => event.language)?.language).toBe('es');
  });
});

describe('processProject: reanudar', () => {
  it('si falla a mitad, lo hecho queda guardado y la segunda vez continúa donde quedó sin repetir nada', async () => {
    const project = await makeProject();
    const firstLog = newLog();
    const failing = new FakeProvider({ failOnBlock: 1 });

    await expect(
      processProject(project.id, makeFile(), {
        deps: deps(firstLog, failing),
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow('boom');

    expect(await getProcessingState(project.id)).toEqual({
      audio: { done: 3, total: 3 },
      transcribedBlocks: 1,
      hasTranscript: false,
    });
    expect(await getStoredTranscript(project.id)).toBeUndefined();
    expect(await listIdeas(project.id)).toEqual([]);
    expect(failing.disposed).toBe(1);

    const secondLog = newLog();
    const working = new FakeProvider();
    const resumedEvents: ProcessingProgress[] = [];
    const outcome = await processProject(project.id, makeFile(), {
      deps: deps(secondLog, working),
      signal: new AbortController().signal,
      onProgress: (event) => resumedEvents.push(event),
    });

    expect(outcome.status).toBe('ok');
    expect(secondLog.blocks).toEqual([]); // el audio no se extrae otra vez
    // El primer aviso de avance da lo ya transcrito (bloque 0 = 300 s) como punto de partida: la pantalla mide
    // la velocidad solo con lo que se transcribe en ESTA ejecución.
    expect(resumedEvents.find((e) => e.audioSeconds)?.audioSeconds).toEqual({
      done: 300,
      total: DURATION,
    });
    expect(working.transcribed).toEqual([1, 2]); // el bloque 0 ya estaba
    expect(resumedEvents.find((e) => e.resumed)?.resumed).toEqual({
      audioBlocks: 3,
      transcribedBlocks: 1,
      totalBlocks: 3,
    });
    // El resultado es el mismo que sin interrupciones.
    expect(await transcriptStarts(project.id)).toEqual(
      Array.from({ length: DURATION }, (_, i) => i),
    );
    expect(working.languages).toEqual(['es', 'es']); // recordó el idioma detectado en el bloque 0
  });

  it('si se corta durante la extracción del audio, continúa por el siguiente bloque', async () => {
    const project = await makeProject();
    const controller = new AbortController();
    const media = fakeMedia(newLog());
    const original = media.readBlock.bind(media);
    media.readBlock = async (block, signal) => {
      const result = await original(block, signal);
      if (block.index === 1) controller.abort(); // la persona cancela justo al terminar el bloque 1
      return result;
    };

    await expect(
      processProject(project.id, makeFile(), {
        deps: { ...deps(newLog(), new FakeProvider()), openMedia: () => Promise.resolve(media) },
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(AbortedError);
    expect((await getAudioMeta(project.id))?.blocksDone).toBe(1);

    const log = newLog();
    const outcome = await processProject(project.id, makeFile(), {
      deps: deps(log, new FakeProvider()),
      signal: new AbortController().signal,
    });
    expect(outcome.status).toBe('ok');
    expect(log.blocks).toEqual([1, 2]);
  });

  it('con el mismo número de bloques pero otra duración, tampoco reutiliza el audio guardado', async () => {
    const project = await makeProject();
    await expect(
      processProject(project.id, makeFile(), {
        deps: deps(newLog(), new FakeProvider({ failOnBlock: 1 })),
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow('boom');

    const log = newLog();
    await processProject(project.id, makeFile(), {
      deps: deps(log, new FakeProvider(), 640), // sigue siendo de 3 bloques, pero dura 10 s menos
      signal: new AbortController().signal,
    });
    expect(log.blocks).toEqual([0, 1, 2]);
  });

  it('si el archivo elegido es otro (mismo tamaño pero otra duración), empieza de cero en vez de mezclar', async () => {
    const project = await makeProject();
    const failing = new FakeProvider({ failOnBlock: 1 });
    await expect(
      processProject(project.id, makeFile(), {
        deps: deps(newLog(), failing),
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow('boom');

    const log = newLog();
    const outcome = await processProject(project.id, makeFile(), {
      deps: deps(log, new FakeProvider(), 400), // otro video: dura 400 s
      signal: new AbortController().signal,
    });
    expect(outcome.status).toBe('ok');
    expect(log.blocks).toEqual([0, 1]); // 400 s son 2 bloques, extraídos de nuevo
    expect((await getStoredTranscript(project.id))?.parsed?.duration).toBe(400);
  });

  it('si cambió el motor de transcripción, descarta los bloques del otro motor y no los mezcla', async () => {
    const project = await makeProject();
    const failing = new FakeProvider({ failOnBlock: 1 });
    await expect(
      processProject(project.id, makeFile(), {
        deps: deps(newLog(), failing),
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow('boom');
    expect(await listAsrBlocks(project.id)).toHaveLength(1);

    const other = new FakeProvider();
    other.id = 'otro-motor';
    await processProject(project.id, makeFile(), {
      deps: deps(newLog(), other),
      signal: new AbortController().signal,
    });
    expect(other.transcribed).toEqual([0, 1, 2]);
    expect((await listAsrBlocks(project.id)).every((block) => block.engine === 'otro-motor')).toBe(
      true,
    );
  });

  it('discardProcessing deja el proyecto como si nunca se hubiera empezado', async () => {
    const project = await makeProject();
    await expect(
      processProject(project.id, makeFile(), {
        deps: deps(newLog(), new FakeProvider({ failOnBlock: 1 })),
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow();
    await discardProcessing(project.id);
    expect(await getProcessingState(project.id)).toEqual({
      audio: null,
      transcribedBlocks: 0,
      hasTranscript: false,
    });
  });
});

describe('processProject: cancelar', () => {
  it('cancelar a mitad de un bloque no guarda ese bloque ni deja transcripción ni ideas', async () => {
    const project = await makeProject();
    const controller = new AbortController();
    const provider = new FakeProvider({ abortOnBlock: { block: 1, controller } });

    await expect(
      processProject(project.id, makeFile(), {
        deps: deps(newLog(), provider),
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(AbortedError);

    expect((await listAsrBlocks(project.id)).map((block) => block.index)).toEqual([0]);
    expect(await getStoredTranscript(project.id)).toBeUndefined();
    expect(await listIdeas(project.id)).toEqual([]);
    expect(provider.disposed).toBe(1);
  });

  it('una señal ya cancelada no empieza nada', async () => {
    const project = await makeProject();
    const controller = new AbortController();
    controller.abort();
    await expect(
      processProject(project.id, makeFile(), {
        deps: deps(newLog(), new FakeProvider()),
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(AbortedError);
    expect(await getAudioMeta(project.id)).toBeUndefined();
  });
});

describe('processProject: casos que no se pueden procesar', () => {
  it('un archivo de otro tamaño no es el del proyecto: no toca nada', async () => {
    const project = await makeProject();
    const outcome = await processProject(project.id, makeFile(SIZE + 1), {
      deps: deps(newLog(), new FakeProvider()),
      signal: new AbortController().signal,
    });
    expect(outcome).toEqual({ status: 'failed', reason: 'wrongFile' });
    expect(await getAudioMeta(project.id)).toBeUndefined();
  });

  it('si el servicio remoto falla, dice cómo y conserva los bloques ya transcritos', async () => {
    const project = await makeProject('groq');
    const provider = new FakeProvider();
    const transcribe = provider.transcribe.bind(provider);
    provider.transcribe = (audio, options) =>
      provider.transcribed.length === 1
        ? Promise.reject(new LlmError('rateLimit', 'HTTP 429'))
        : transcribe(audio, options);
    const outcome = await processProject(project.id, makeFile(), {
      deps: deps(newLog(), provider),
      signal: new AbortController().signal,
    });
    expect(outcome).toEqual({
      status: 'failed',
      reason: 'service',
      service: 'rateLimit',
      detail: 'HTTP 429',
    });
    expect(await listAsrBlocks(project.id)).toHaveLength(1);
  });

  it('un motor remoto sin clave se avisa en vez de fallar', async () => {
    const project = await makeProject('groq');
    const outcome = await processProject(project.id, makeFile(), {
      deps: deps(newLog(), null),
      signal: new AbortController().signal,
    });
    expect(outcome).toEqual({ status: 'failed', reason: 'engineUnavailable' });
  });

  it('un proyecto que es solo una transcripción no tiene nada que procesar', async () => {
    const base = newProjectInput();
    const project = await createProject({
      ...base,
      source: { ...base.source, kind: 'transcript', size: SIZE },
    });
    const outcome = await processProject(project.id, makeFile(), {
      deps: deps(newLog(), new FakeProvider()),
      signal: new AbortController().signal,
    });
    expect(outcome).toEqual({ status: 'failed', reason: 'notMedia' });
  });

  it.each(['noAudio', 'cannotDecode', 'unreadable'] as const)(
    'si el archivo no se puede leer ("%s") devuelve ese motivo y no escribe nada',
    async (reason) => {
      const project = await makeProject();
      const outcome = await processProject(project.id, makeFile(), {
        deps: {
          ...deps(newLog(), new FakeProvider()),
          openMedia: () => Promise.reject(new AudioReadError(reason, 'ac3')),
        },
        signal: new AbortController().signal,
      });
      expect(outcome).toEqual({ status: 'failed', reason, detail: 'ac3' });
      expect(await getAudioMeta(project.id)).toBeUndefined();
    },
  );

  it('un error inesperado al abrir el archivo se propaga (la pantalla lo muestra con "copiar detalles")', async () => {
    const project = await makeProject();
    await expect(
      processProject(project.id, makeFile(), {
        deps: {
          ...deps(newLog(), new FakeProvider()),
          openMedia: () => Promise.reject(new Error('se acabó la memoria')),
        },
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow('se acabó la memoria');
  });

  it('si no se oye ninguna palabra, lo dice y conserva lo transcrito para no repetir el trabajo', async () => {
    const project = await makeProject();
    const outcome = await processProject(project.id, makeFile(), {
      deps: deps(newLog(), new FakeProvider({ silent: true })),
      signal: new AbortController().signal,
    });
    expect(outcome).toEqual({ status: 'failed', reason: 'noSpeech' });
    expect(await getStoredTranscript(project.id)).toBeUndefined();
    expect(await listAsrBlocks(project.id)).toHaveLength(3);
  });

  it('un proyecto que no existe lanza el error de siempre', async () => {
    await expect(
      processProject('no-existe', makeFile(), {
        deps: deps(newLog(), new FakeProvider()),
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(/No existe/);
  });
});

describe('getProcessingState', () => {
  it('un proyecto sin empezar no tiene nada guardado', async () => {
    const project = await makeProject();
    expect(await getProcessingState(project.id)).toEqual({
      audio: null,
      transcribedBlocks: 0,
      hasTranscript: false,
    });
  });

  it('cuenta los bloques transcritos que hay guardados', async () => {
    const project = await makeProject();
    await putAsrBlock({
      projectId: project.id,
      index: 0,
      engine: 'x',
      language: 'es',
      coreStart: 0,
      coreEnd: 300,
      isLast: false,
      words: [],
    });
    expect((await getProcessingState(project.id)).transcribedBlocks).toBe(1);
  });
});

describe('una transcripción de Whisper por un archivo .tijo.json', () => {
  it('sobrevive a exportar e importar: sin texto original, con su proveedor y con los tiempos de cada palabra', async () => {
    const project = await makeProject();
    await processProject(project.id, makeFile(), {
      deps: deps(newLog(), new FakeProvider()),
      signal: new AbortController().signal,
    });
    const original = (await getStoredTranscript(project.id))?.parsed;
    expect(original?.provider).toBe('fake-whisper');

    // Por el disco de verdad: a texto y de vuelta (zod descarta en silencio lo que no conoce).
    const onDisk: unknown = JSON.parse(JSON.stringify(await exportProject(project.id)));
    const parsed = parseProjectFile(onDisk);
    if (!parsed.ok) throw new Error('el archivo exportado no es válido');
    // Lo que importa la aplicación es lo que devolvió zod (no el JSON crudo): ahí se pierde lo que no se declaró.
    const imported = await importProjectFile(parsed.file);

    const copy = await getStoredTranscript(imported.id);
    expect(copy?.raw).toBeUndefined();
    expect(copy?.parsed).toEqual(original);
    expect(copy?.parsed?.wordTimings).toBeUndefined(); // sigue siendo "exacto"
    expect(copy?.parsed?.segments.flatMap((s) => s.words)).toHaveLength(DURATION);
    expect((await listIdeas(imported.id)).length).toBe((await listIdeas(project.id)).length);
  });
});

describe('processProject: reanudar sin volver a elegir el archivo', () => {
  /** Deja el audio ya extraído y la transcripción a medias (falla en el bloque 1). */
  async function projectWithAudioDone() {
    const project = await makeProject();
    await expect(
      processProject(project.id, makeFile(), {
        deps: deps(newLog(), new FakeProvider({ failOnBlock: 1 })),
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow('boom');
    return project;
  }

  it('si el audio ya está todo extraído, sigue SIN el archivo y sin tocarlo', async () => {
    const project = await projectWithAudioDone();
    const log = newLog();
    const provider = new FakeProvider();
    let opened = 0;
    const outcome = await processProject(project.id, null, {
      deps: {
        ...deps(log, provider),
        openMedia: () => (opened++, Promise.reject(new Error('no debe abrirse'))),
      },
      signal: new AbortController().signal,
      fallbackLanguage: 'es',
    });
    expect(outcome.status).toBe('ok');
    expect(opened).toBe(0);
    expect(log.blocks).toEqual([]);
    expect(provider.transcribed).toEqual([1, 2]); // el bloque 0 ya estaba
    expect(await transcriptStarts(project.id)).toEqual(
      Array.from({ length: DURATION }, (_, i) => i),
    );
  });

  it('informa qué había guardado y mantiene la duración del proyecto', async () => {
    const project = await projectWithAudioDone();
    const events: ProcessingProgress[] = [];
    await processProject(project.id, null, {
      deps: deps(newLog(), new FakeProvider()),
      signal: new AbortController().signal,
      fallbackLanguage: 'es',
      onProgress: (event) => events.push(event),
    });
    expect(events.find((e) => e.resumed)?.resumed).toEqual({
      audioBlocks: 3,
      transcribedBlocks: 1,
      totalBlocks: 3,
    });
    expect((await getStoredTranscript(project.id))?.parsed?.duration).toBe(DURATION);
  });

  it('si el audio NO está completo, pide el archivo y no escribe nada', async () => {
    const project = await makeProject();
    const controller = new AbortController();
    const media = fakeMedia(newLog());
    const original = media.readBlock.bind(media);
    media.readBlock = async (block, signal) => {
      const result = await original(block, signal);
      if (block.index === 1) controller.abort(); // se corta con 1 de 3 bloques extraídos
      return result;
    };
    await expect(
      processProject(project.id, makeFile(), {
        deps: { ...deps(newLog(), new FakeProvider()), openMedia: () => Promise.resolve(media) },
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(AbortedError);
    const before = await getProcessingState(project.id);

    const outcome = await processProject(project.id, null, {
      deps: deps(newLog(), new FakeProvider()),
      signal: new AbortController().signal,
      fallbackLanguage: 'es',
    });
    expect(outcome).toEqual({ status: 'failed', reason: 'needsFile' });
    expect(await getProcessingState(project.id)).toEqual(before);
  });

  it('un proyecto que nunca se empezó también pide el archivo', async () => {
    const project = await makeProject();
    const outcome = await processProject(project.id, null, {
      deps: deps(newLog(), new FakeProvider()),
      signal: new AbortController().signal,
      fallbackLanguage: 'es',
    });
    expect(outcome).toEqual({ status: 'failed', reason: 'needsFile' });
  });

  it('con el audio completo y un archivo EQUIVOCADO sigue pidiendo el correcto (no lo ignora)', async () => {
    const project = await projectWithAudioDone();
    const outcome = await processProject(project.id, makeFile(SIZE + 1), {
      deps: deps(newLog(), new FakeProvider()),
      signal: new AbortController().signal,
      fallbackLanguage: 'es',
    });
    expect(outcome).toEqual({ status: 'failed', reason: 'wrongFile' });
  });
});
