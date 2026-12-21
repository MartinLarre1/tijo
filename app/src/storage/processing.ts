// Procesar un video: leer el archivo, extraer el audio, transcribirlo y generar las ideas.
//
// Cada etapa guarda lo hecho **bloque a bloque** (ver `db.ts`): si se cancela, se cierra la pestaña o algo falla,
// al volver se retoma desde el último bloque completo, sin repetir lo ya hecho. Las IDEAS, en cambio, siguen
// confirmándose de una sola vez al final (`runAnalysis`), así un trabajo a medias nunca deja ideas a medias.
//
// Todo lo que toca el navegador (workers, WebCodecs, el modelo) entra por `ProcessingDeps`: así la lógica se
// prueba con dobles, sin modelo ni video.

import { AudioReadError, type AudioFailure } from '@/audio/errors';
import type { OpenedMedia } from '@/audio/extract';
import { BLOCK_OVERLAP_SECONDS, BLOCK_SECONDS, planBlocks } from '@/core/audio-blocks';
import { ENERGY_STEP_SECONDS, loudestWindow } from '@/core/audio-energy';
import { floatToInt16, int16ToFloat } from '@/core/pcm';
import type { ProcessingStage } from '@/core/processing-stages';
import { buildTranscript, cleanWords, mergeBlocks, type TimedWord } from '@/core/transcript-merge';
import type { TranscriptionEngine } from '@/core/types';
import { wordsInCore } from '@/core/whisper-windows';
import type { LoadedInfo } from '@/providers/transcription/protocol';
import {
  AbortedError,
  type DownloadProgress,
  type TranscriptionProvider,
} from '@/providers/transcription/types';
import { runAnalysis } from './analysis';
import {
  NotFoundError,
  clearAsrBlocks,
  discardProcessing,
  getAudioBlock,
  getAudioMeta,
  getProject,
  getStoredTranscript,
  listAsrBlocks,
  putAsrBlock,
  putAudioBlock,
  startAudio,
  updateProject,
  type StoredAudio,
} from './db';

export type ProcessingProgress = {
  stage: ProcessingStage;
  /** Avance dentro de la etapa, de 0 a 1. */
  fraction: number;
  /** Segundos de audio ya transcritos y totales: sirve para estimar el tiempo que falta. */
  audioSeconds?: { done: number; total: number };
  /** Mientras se descarga el modelo (solo la primera vez). */
  download?: DownloadProgress;
  /** Cómo quedó cargado el modelo (CPU/GPU, hilos). */
  model?: LoadedInfo;
  /** Idioma con el que se transcribe (el elegido o el detectado). */
  language?: string;
  /** Si se retomó trabajo anterior: cuánto ya estaba hecho. */
  resumed?: { audioBlocks: number; transcribedBlocks: number; totalBlocks: number };
};

export type ProcessingFailure =
  | AudioFailure
  /** El archivo elegido no es el del proyecto (distinto tamaño). */
  | 'wrongFile'
  /** El motor elegido (Groq, OpenAI) todavía no está disponible. */
  | 'engineUnavailable'
  /** Se transcribió, pero no se oyó ninguna palabra. */
  | 'noSpeech'
  /** El proyecto no tiene un video o audio que procesar (es solo una transcripción). */
  | 'notMedia';

export type ProcessingOutcome =
  | { status: 'ok'; ideas: number; words: number }
  | { status: 'failed'; reason: ProcessingFailure; detail?: string };

export type ProcessingDeps = {
  openMedia: (file: Blob) => Promise<OpenedMedia>;
  createProvider: (engine: TranscriptionEngine) => TranscriptionProvider | null;
  now?: () => Date;
};

export type ProcessingOptions = {
  deps: ProcessingDeps;
  /**
   * Idioma que se usa si el proyecto dice "autodetectar" y el motor no logra detectarlo (por ejemplo, el audio es
   * casi todo música). El motor local NO detecta solo: sin idioma asume inglés.
   */
  fallbackLanguage: string;
  signal: AbortSignal;
  onProgress?: (progress: ProcessingProgress) => void;
};

const isAbort = (error: unknown) =>
  error instanceof AbortedError || (error instanceof DOMException && error.name === 'AbortError');

/** Cuánto trabajo guardado hay de un proyecto (para ofrecer "Reanudar"). */
export type ProcessingState = {
  /** Bloques de audio ya extraídos y total (null si nunca se empezó). */
  audio: { done: number; total: number } | null;
  /** Bloques ya transcritos. */
  transcribedBlocks: number;
  /** Ya hay una transcripción completa del proyecto. */
  hasTranscript: boolean;
};

export async function getProcessingState(projectId: string): Promise<ProcessingState> {
  const [meta, blocks, stored] = await Promise.all([
    getAudioMeta(projectId),
    listAsrBlocks(projectId),
    getStoredTranscript(projectId),
  ]);
  return {
    audio: meta ? { done: meta.blocksDone, total: meta.blockCount } : null,
    transcribedBlocks: blocks.length,
    hasTranscript: Boolean(stored?.parsed),
  };
}

/** Descarta lo avanzado (audio por bloques y transcripción por bloques) para empezar de cero. */
export { discardProcessing };

export async function processProject(
  projectId: string,
  file: File,
  options: ProcessingOptions,
): Promise<ProcessingOutcome> {
  const { deps, signal, onProgress } = options;
  const emit = (progress: ProcessingProgress) => onProgress?.(progress);
  const throwIfAborted = () => {
    if (signal.aborted) throw new AbortedError();
  };

  const project = await getProject(projectId);
  if (!project) throw new NotFoundError(projectId);
  if (project.source.kind === 'transcript') return { status: 'failed', reason: 'notMedia' };
  const provider = deps.createProvider(project.settings.engine);
  if (!provider) return { status: 'failed', reason: 'engineUnavailable' };
  if (project.source.size > 0 && file.size !== project.source.size) {
    return { status: 'failed', reason: 'wrongFile' };
  }

  let media: OpenedMedia | null = null;
  try {
    // ---- 1. Leer el archivo ----
    emit({ stage: 'read', fraction: 0 });
    try {
      media = await deps.openMedia(file);
    } catch (error) {
      if (error instanceof AudioReadError) {
        return { status: 'failed', reason: error.reason, detail: error.detail };
      }
      throw error;
    }
    throwIfAborted();
    const { info } = media;
    const plan = planBlocks(info.duration);
    if (plan.length === 0) return { status: 'failed', reason: 'noAudio' };

    // Datos del archivo que no se conocían al crear el proyecto (duración exacta, fotogramas por segundo...).
    const source = project.source;
    if (
      Math.abs(source.duration - info.duration) > 0.5 ||
      (info.fps !== undefined && source.fps !== info.fps)
    ) {
      await updateProject(projectId, {
        source: {
          ...source,
          duration: info.duration,
          ...(info.fps !== undefined ? { fps: info.fps } : {}),
          ...(info.width !== undefined ? { width: info.width } : {}),
          ...(info.height !== undefined ? { height: info.height } : {}),
        },
      });
    }
    emit({ stage: 'read', fraction: 1 });

    // ---- 2. Extraer el audio, de a un bloque ----
    let meta = await getAudioMeta(projectId);
    const usable =
      meta !== undefined &&
      meta.fileSize === file.size &&
      meta.blockSeconds === BLOCK_SECONDS &&
      meta.blockCount === plan.length &&
      Math.abs(meta.duration - info.duration) < 0.5;
    if (!meta || !usable) {
      const fresh: StoredAudio = {
        projectId,
        fileName: file.name,
        fileSize: file.size,
        duration: info.duration,
        sampleRate: 16000,
        blockSeconds: BLOCK_SECONDS,
        overlapSeconds: BLOCK_OVERLAP_SECONDS,
        blockCount: plan.length,
        blocksDone: 0,
        energyStepSeconds: ENERGY_STEP_SECONDS,
        energy: new Float32Array(Math.ceil(info.duration / ENERGY_STEP_SECONDS) + 1),
      };
      await startAudio(fresh);
      meta = fresh;
    }

    const previouslyTranscribed = (await listAsrBlocks(projectId)).length;
    if (meta.blocksDone > 0 || previouslyTranscribed > 0) {
      emit({
        stage: 'audio',
        fraction: meta.blocksDone / plan.length,
        resumed: {
          audioBlocks: meta.blocksDone,
          transcribedBlocks: previouslyTranscribed,
          totalBlocks: plan.length,
        },
      });
    }

    for (let index = meta.blocksDone; index < plan.length; index += 1) {
      throwIfAborted();
      const block = plan[index];
      if (!block) break;
      emit({ stage: 'audio', fraction: index / plan.length });
      const { pcm, energy } = await media.readBlock(block, signal);
      throwIfAborted();
      await putAudioBlock(
        projectId,
        index,
        floatToInt16(pcm),
        energy,
        Math.round(block.coreStart / ENERGY_STEP_SECONDS),
      );
    }
    emit({ stage: 'audio', fraction: 1 });
    if (project.stage === 'created') await updateProject(projectId, { stage: 'audio' });
    media.close();
    media = null;

    // ---- 3. Transcribir, de a un bloque ----
    throwIfAborted();
    emit({ stage: 'transcribe', fraction: 0 });
    const loaded = await provider.prepare({
      signal,
      onDownload: (download) => emit({ stage: 'transcribe', fraction: 0, download }),
    });

    let stored = await listAsrBlocks(projectId);
    if (stored.some((block) => block.engine !== provider.id)) {
      // Otro motor hizo esos bloques: mezclar dos motores daría un texto desparejo. Se empieza este de cero.
      await clearAsrBlocks(projectId);
      stored = [];
    }
    const forced = project.settings.language === 'auto' ? null : project.settings.language;
    const firstStored = stored.find((block) => block.language !== 'auto');
    let language: string | null = forced ?? firstStored?.language ?? null;
    if (language === null) {
      // El motor local NO detecta el idioma solo (sin idioma asume inglés y el texto sale como galimatías): se le
      // pregunta antes de empezar, con la parte del audio que más voz tiene. Si no logra decidir, se usa el
      // idioma de la interfaz en vez de arriesgar el inglés.
      throwIfAborted();
      const first = await getAudioBlock(projectId, 0);
      const sample = first ? loudestWindow(int16ToFloat(first), 16000) : null;
      const detect = provider.detectLanguage?.bind(provider);
      const detected = sample && detect ? await detect(sample, { signal }) : null;
      language = detected ?? options.fallbackLanguage;
    }
    const doneIndexes = new Set(stored.map((block) => block.index));

    const coreSeconds = (index: number) => {
      const block = plan[index];
      return block ? block.coreEnd - block.coreStart : 0;
    };
    const secondsDone = (extra = 0) =>
      plan.reduce(
        (sum, _block, index) => sum + (doneIndexes.has(index) ? coreSeconds(index) : 0),
        0,
      ) + extra;

    // Punto de partida de ESTA ejecución: lo que ya estaba transcrito (si se reanuda) no cuenta para medir la
    // velocidad, o el tiempo que falta saldría demasiado optimista.
    emit({
      stage: 'transcribe',
      fraction: secondsDone() / info.duration,
      audioSeconds: { done: secondsDone(), total: info.duration },
      model: loaded,
      language,
    });

    for (const block of plan) {
      if (doneIndexes.has(block.index)) continue;
      throwIfAborted();
      const raw = await getAudioBlock(projectId, block.index);
      if (!raw) throw new Error(`Falta el audio guardado del bloque ${block.index + 1}`);

      const base = secondsDone();
      const words = await provider.transcribe(int16ToFloat(raw), {
        language,
        signal,
        onProgress: (fraction) =>
          emit({
            stage: 'transcribe',
            fraction: (base + fraction * coreSeconds(block.index)) / info.duration,
            audioSeconds: {
              done: base + fraction * coreSeconds(block.index),
              total: info.duration,
            },
          }),
      });
      throwIfAborted();

      // Los tiempos vienen desde el inicio del bloque: se pasan al eje del video y se queda solo el núcleo.
      const absolute: TimedWord[] = words.map((word) => ({
        text: word.text,
        start: word.start + block.start,
        end: word.end + block.start,
      }));
      const core = wordsInCore(absolute, { ...block, isLast: block.index === plan.length - 1 });

      await putAsrBlock({
        projectId,
        index: block.index,
        engine: provider.id,
        language,
        coreStart: block.coreStart,
        coreEnd: block.coreEnd,
        isLast: block.index === plan.length - 1,
        words: core,
      });
      doneIndexes.add(block.index);
      emit({
        stage: 'transcribe',
        fraction: secondsDone() / info.duration,
        audioSeconds: { done: secondsDone(), total: info.duration },
      });
    }
    emit({ stage: 'transcribe', fraction: 1 });

    // ---- 4 y 5. Juntar los bloques, segmentar y puntuar ----
    throwIfAborted();
    const blocks = await listAsrBlocks(projectId);
    const words = cleanWords(
      mergeBlocks(
        blocks.map((block) => ({
          coreStart: block.coreStart,
          coreEnd: block.coreEnd,
          isLast: block.isLast,
          words: block.words,
        })),
      ),
    );
    if (words.length === 0) return { status: 'failed', reason: 'noSpeech' };

    const transcript = buildTranscript({
      words,
      language,
      duration: info.duration,
      provider: provider.id,
      createdAt: (deps.now?.() ?? new Date()).toISOString(),
    });

    emit({ stage: 'segment', fraction: 0 });
    const analysis = await runAnalysis(projectId, {
      mode: 'replace',
      replaceTranscript: { parsed: transcript },
      signal,
      onProgress: (progress) => {
        if (progress.stage === 'segmenting') {
          emit({ stage: 'segment', fraction: Math.min(1, progress.fraction / 0.1) });
        } else {
          emit({
            stage: 'score',
            fraction: Math.min(1, Math.max(0, (progress.fraction - 0.1) / 0.9)),
          });
        }
      },
    });
    if (analysis.status !== 'ok') return { status: 'failed', reason: 'noSpeech' };

    emit({ stage: 'done', fraction: 1 });
    return { status: 'ok', ideas: analysis.ideas.length, words: words.length };
  } catch (error) {
    // Cancelar (o salir de la pantalla) cuenta igual aunque el error venga de un worker o de otra capa.
    if (signal.aborted || isAbort(error)) throw new AbortedError();
    throw error;
  } finally {
    media?.close();
    provider.dispose();
  }
}
