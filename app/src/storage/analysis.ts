// Analizar un proyecto: interpretar la transcripción y generar ideas. Hoy solo hay el proveedor por reglas;
// la IA llega en la Fase 7.
//
// Regla de oro: **un análisis se confirma de una sola vez al final** (`commitIdeas`, una transacción). Hasta
// entonces no se ha escrito nada, así cancelar o fallar deja el proyecto exactamente como estaba. Y al
// confirmar se releen las ideas de la base, no las del inicio: un análisis largo puede cruzarse con lo que la
// persona hace mientras corre (marcar una favorita, renombrar), y eso no se debe pisar.

import { makeEnergyScorer } from '@/core/audio-energy';
import { isUntouched, targetCount } from '@/core/ideas';
import { overlapRatio } from '@/core/segment';
import { parseTranscript, type ParseWarning } from '@/core/transcript-parse';
import type { Idea, ProjectSettings, RawTranscript, Transcript } from '@/core/types';
import { getLimits } from '@/plans/limits';
import { HeuristicIdeas } from '@/providers/ideas/heuristic';
import type { IdeaProgress } from '@/providers/ideas/types';
import {
  NotFoundError,
  commitIdeas,
  getEnergyTrack,
  getProject,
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

export type AnalysisOptions = {
  mode: AnalysisMode;
  /** 0-4, solo para `replace`. */
  sensitivityLevel?: number;
  /**
   * Reemplaza la transcripción del proyecto. Las ideas anteriores se descartan **todas** (eran de otro texto),
   * y todo se guarda al terminar: si se cancela, no cambia nada.
   */
  replaceTranscript?: PreparedTranscript;
  signal?: AbortSignal;
  onProgress?: (progress: IdeaProgress) => void;
};

export type AnalysisOutcome =
  | { status: 'ok'; ideas: Idea[]; added: number }
  | { status: 'noTranscript' | 'noTimings' | 'empty' | 'noCues' };

const rangeOf = (idea: Idea) => ({
  start: idea.edits?.start ?? idea.start,
  end: idea.edits?.end ?? idea.end,
});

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
  const settings: ProjectSettings = project.settings;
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

  const fresh =
    wanted > 0 && room > 0
      ? await HeuristicIdeas.generate({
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
        })
      : [];

  if (options.signal?.aborted) throw new DOMException('Análisis cancelado', 'AbortError');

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
      for (const idea of fresh) {
        if (retained.length + accepted.length >= maxIdeasPerProject) break;
        const clashes = [...retained, ...accepted].some(
          (other) => overlapRatio(idea, rangeOf(other)) > 0.5,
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
      return { stage, source };
    },
  });
  return { status: 'ok', ideas, added };
}
