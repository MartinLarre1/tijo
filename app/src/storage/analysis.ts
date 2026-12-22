// Analizar un proyecto: interpretar la transcripción y generar ideas, con reglas locales o con la IA que eligió la
// persona (si la IA falla, ver `generateFresh`).
//
// Regla de oro: **un análisis se confirma de una sola vez al final** (`commitIdeas`, una transacción). Hasta
// entonces no se ha escrito nada, así cancelar o fallar deja el proyecto exactamente como estaba. Y al
// confirmar se releen las ideas de la base, no las del inicio: un análisis largo puede cruzarse con lo que la
// persona hace mientras corre (marcar una favorita, renombrar), y eso no se debe pisar.

import { makeEnergyScorer } from '@/core/audio-energy';
import { clipRange } from '@/core/clip';
import { isUntouched, targetCount } from '@/core/ideas';
import { overlapRatio } from '@/core/segment';
import { parseTranscript, type ParseWarning } from '@/core/transcript-parse';
import type { Idea, IdeasMode, ProjectSettings, RawTranscript, Transcript } from '@/core/types';
import { getLimits } from '@/plans/limits';
import { createAiIdeas, estimateAi, type AiEstimate } from '@/providers/ideas/ai';
import { HeuristicIdeas } from '@/providers/ideas/heuristic';
import type { IdeaProgress, IdeaRequest } from '@/providers/ideas/types';
import { createLlmClient, type CreateLlmClient } from '@/providers/llm';
import { LlmError, type LlmErrorKind } from '@/providers/llm/errors';
import { AI_PROVIDERS, aiTarget, type AiTarget } from '@/providers/models';
import {
  NotFoundError,
  commitIdeas,
  getEnergyTrack,
  getProject,
  getSettings,
  getStoredTranscript,
  listIdeas,
} from './db';

/** Una transcripción interpretada y lista para reemplazar a la del proyecto (todavía sin guardar). */
export type PreparedTranscript = { raw?: RawTranscript; parsed: Transcript };

export type PrepareOutcome =
  | { ok: true; transcript: PreparedTranscript; warnings: ParseWarning[] }
  | { ok: false; error: 'empty' | 'noTimings' | 'noCues' };

/**
 * Interpreta un texto SRT/VTT **sin guardar nada**. Un texto sin tiempos no sirve para generar ideas
 * (`noTimings`). Se pasa luego a `runAnalysis({ replaceTranscript })`, que lo guarda junto con las ideas nuevas.
 */
export function prepareTranscript(text: string, fileName?: string): PrepareOutcome {
  const result = parseTranscript(text);
  if (!result.ok) return result;
  const raw: RawTranscript = {
    text,
    format: result.format,
    ...(fileName ? { fileName } : {}),
  };
  return { ok: true, transcript: { raw, parsed: result.transcript }, warnings: result.warnings };
}

export type AnalysisMode =
  /** Reemplaza las ideas que la persona no tocó; conserva favoritas, en exportación, descartadas, editadas y renombradas. */
  | 'replace'
  /** Conserva TODAS las ideas y añade más. */
  | 'more';

/** Qué hacer antes de enviar el texto a la IA: enviarlo, usar las reglas locales esta vez, o no hacer nada. */
export type AiDecision = 'ai' | 'rules' | 'cancel';

export type AiOptions = {
  /** Se llama SIEMPRE antes de enviar nada, con el costo aproximado, para mostrarlo o pedir confirmación. */
  confirm: (estimate: AiEstimate, target: AiTarget) => AiDecision | Promise<AiDecision>;
  /** Solo para las pruebas. */
  createClient?: CreateLlmClient;
};

export type AnalysisOptions = {
  mode: AnalysisMode;
  /** 0-4, solo para `replace`. */
  sensitivityLevel?: number;
  /** Cambia el modo del proyecto (reglas o IA). Se guarda junto con las ideas: si se cancela o falla, no cambia. */
  ideasMode?: IdeasMode;
  /** Hace falta si el proyecto usa IA. Sin esto no se envía nada. */
  ai?: AiOptions;
  /**
   * Reemplaza la transcripción del proyecto. Las ideas anteriores se descartan **todas** (eran de otro texto),
   * y todo se guarda al terminar: si se cancela, no cambia nada.
   */
  replaceTranscript?: PreparedTranscript;
  signal?: AbortSignal;
  onProgress?: (progress: IdeaProgress) => void;
};

/** La IA no respondió (se usaron las reglas) o respondió solo una parte. */
export type AiProblem = { kind: 'fallback' | 'partial'; error: LlmErrorKind };

export type AnalysisOutcome =
  | { status: 'ok'; ideas: Idea[]; added: number; aiProblem?: AiProblem }
  | { status: 'noTranscript' | 'noTimings' | 'empty' | 'noCues' };

const cancelled = () => new DOMException('Análisis cancelado', 'AbortError');

/** Espera una promesa que no sabe de cancelaciones (un diálogo abierto) sin quedarse colgada si se cancela. */
function orAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(cancelled());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(cancelled());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

type Fresh = { ideas: Idea[]; aiProblem?: AiProblem; declined?: boolean };

/**
 * Las ideas nuevas, con IA si el proyecto la usa. Si la IA falla se usan las reglas y se avisa, SALVO que eso fuera a
 * reemplazar ideas que ya están (`mayFallBack` false): ahí se lanza el error y todo queda como estaba.
 */
async function generateFresh(
  request: IdeaRequest,
  ai: AiOptions | undefined,
  mayFallBack: boolean,
): Promise<Fresh> {
  if (request.settings.mode !== 'ai') return { ideas: await HeuristicIdeas.generate(request) };
  try {
    const target = ai ? aiTarget(await getSettings()) : null;
    if (!ai || !target) throw new LlmError('noKey');
    const decision = await orAbort(
      Promise.resolve(ai.confirm(estimateAi(request, target), target)),
      request.signal,
    );
    if (decision === 'cancel') throw cancelled();
    if (decision === 'rules')
      return { ideas: await HeuristicIdeas.generate(request), declined: true };
    let aiProblem: AiProblem | undefined;
    const provider = createAiIdeas({
      client: (ai.createClient ?? createLlmClient)(target),
      blockMinutes: AI_PROVIDERS[target.provider].blockMinutes,
      onPartial: (error) => {
        aiProblem = { kind: 'partial', error: error.kind };
      },
    });
    return { ideas: await provider.generate(request), aiProblem };
  } catch (error) {
    if (!(error instanceof LlmError) || !mayFallBack) throw error;
    return {
      ideas: await HeuristicIdeas.generate(request),
      aiProblem: { kind: 'fallback', error: error.kind },
    };
  }
}

export async function runAnalysis(
  projectId: string,
  options: AnalysisOptions,
): Promise<AnalysisOutcome> {
  const project = await getProject(projectId);
  if (!project) throw new NotFoundError(projectId);

  // Qué transcripción se analiza y si hay que guardarla al terminar (nueva, o interpretada desde el texto pegado).
  let toSave: PreparedTranscript | undefined = options.replaceTranscript;
  let transcript = toSave?.parsed;
  if (!transcript) {
    const stored = await getStoredTranscript(projectId);
    transcript = stored?.parsed;
    if (!transcript && stored?.raw) {
      const parsed = parseTranscript(stored.raw.text);
      if (!parsed.ok) return { status: parsed.error };
      transcript = parsed.transcript;
      toSave = { raw: stored.raw, parsed: transcript };
    }
  }
  if (!transcript) return { status: 'noTranscript' };

  const replacing = options.replaceTranscript !== undefined;
  const existing = replacing ? [] : await listIdeas(projectId);
  const keep =
    options.mode === 'more' || replacing ? existing : existing.filter((idea) => !isUntouched(idea));
  const settings: ProjectSettings = {
    ...project.settings,
    mode: options.ideasMode ?? project.settings.mode,
  };
  const { maxIdeasPerProject } = getLimits();
  const room = Math.max(0, maxIdeasPerProject - keep.length);

  // Cuántas ideas NUEVAS hacen falta.
  const wanted =
    options.mode === 'more' && !replacing
      ? Math.max(3, Math.ceil(existing.filter((idea) => idea.status !== 'discarded').length * 0.5))
      : Math.max(
          0,
          targetCount(transcript.duration, {
            count: settings.ideaCount,
            sensitivityLevel: options.sensitivityLevel,
            maxIdeas: maxIdeasPerProject,
          }) - keep.length,
        );

  // La energía del audio (Fase 4) solo existe si Tijo extrajo el audio de este video. Sin ella, el puntaje
  // reparte ese peso entre los demás criterios.
  const track = await getEnergyTrack(projectId);
  const energy = track ? (makeEnergyScorer(track) ?? undefined) : undefined;

  const fresh: Fresh =
    wanted > 0 && room > 0
      ? await generateFresh(
          {
            projectId,
            transcript,
            settings,
            keep,
            count: Math.min(wanted, room),
            sensitivityLevel: 2, // la sensibilidad ya está aplicada en `wanted`
            maxIdeas: room,
            energy,
            signal: options.signal,
            onProgress: options.onProgress,
          },
          options.ai,
          existing.length === 0 || options.mode === 'more',
        )
      : { ideas: [] };

  if (options.signal?.aborted) throw cancelled();

  const keptIds = new Set(keep.map((idea) => idea.id));
  const { ideas, added } = await commitIdeas(projectId, {
    transcript: toSave,
    merge: (current) => {
      // Con las ideas de AHORA: se conserva lo que la persona tocó mientras corría el análisis (en su versión
      // más reciente), y se descarta lo nuevo que choque con eso o que ya no quepa en el tope del plan.
      const retained = replacing
        ? []
        : options.mode === 'more'
          ? current
          : current.filter((idea) => keptIds.has(idea.id) || !isUntouched(idea));
      const accepted: Idea[] = [];
      for (const idea of fresh.ideas) {
        if (retained.length + accepted.length >= maxIdeasPerProject) break;
        const clashes = [...retained, ...accepted].some(
          (other) => overlapRatio(idea, clipRange(other)) > 0.5,
        );
        if (!clashes) accepted.push(idea);
      }
      const all = [...retained, ...accepted];
      return { ideas: all, result: { ideas: all, added: accepted.length } };
    },
    project: (current, finalIdeas) => {
      // Una transcripción nueva invalida lo exportado: 'done' solo se conserva si no cambió el texto.
      const stage =
        finalIdeas.length > 0
          ? current.stage === 'done' && !replacing
            ? 'done'
            : 'ideated'
          : toSave
            ? 'transcribed'
            : current.stage;
      const source =
        toSave && current.source.kind === 'transcript'
          ? { ...current.source, duration: toSave.parsed.duration }
          : current.source;
      const mode = fresh.declined ? current.settings.mode : settings.mode;
      return { stage, source, settings: { ...current.settings, mode } };
    },
  });
  return {
    status: 'ok',
    ideas,
    added,
    ...(fresh.aiProblem ? { aiProblem: fresh.aiProblem } : {}),
  };
}
