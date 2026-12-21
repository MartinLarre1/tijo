// Analizar un proyecto: importar/interpretar la transcripción y generar ideas, guardando cada etapa en
// IndexedDB para poder reanudar. Hoy solo hay el proveedor por reglas; la IA llega en la Fase 7.

import { isUntouched, targetCount } from '@/core/ideas';
import { parseTranscript, type ParseWarning } from '@/core/transcript-parse';
import type { Idea, ProjectSettings, RawTranscript, Transcript } from '@/core/types';
import { getLimits } from '@/plans/limits';
import { HeuristicIdeas } from '@/providers/ideas/heuristic';
import type { IdeaProgress } from '@/providers/ideas/types';
import {
  NotFoundError,
  getProject,
  getStoredTranscript,
  listIdeas,
  replaceIdeas,
  saveTranscript,
  updateProject,
} from './db';

export type ImportOutcome =
  | { ok: true; transcript: Transcript; warnings: ParseWarning[] }
  | { ok: false; error: 'empty' | 'noTimings' | 'noCues' };

/**
 * Interpreta un texto SRT/VTT y lo guarda como la transcripción del proyecto. Un texto sin tiempos no sirve
 * para generar ideas: se devuelve `noTimings` y no se guarda nada.
 */
export async function importTranscriptText(
  projectId: string,
  text: string,
  fileName?: string,
): Promise<ImportOutcome> {
  const project = await getProject(projectId);
  if (!project) throw new NotFoundError(projectId);

  const result = parseTranscript(text);
  if (!result.ok) return result;

  const raw: RawTranscript = {
    text,
    format: result.format,
    ...(fileName ? { fileName } : {}),
  };
  await saveTranscript(projectId, { raw, parsed: result.transcript });
  // Una transcripción nueva invalida las ideas anteriores (se generaron sobre otro texto).
  await replaceIdeas(projectId, []);
  await updateProject(projectId, {
    stage: 'transcribed',
    // Un proyecto de solo transcripción no tiene video: su duración es la de la transcripción.
    ...(project.source.kind === 'transcript'
      ? { source: { ...project.source, duration: result.transcript.duration } }
      : {}),
  });
  return { ok: true, transcript: result.transcript, warnings: result.warnings };
}

export type AnalysisMode =
  /** Reemplaza las ideas que la persona no tocó; conserva favoritas, en exportación, descartadas y editadas. */
  | 'replace'
  /** Conserva TODAS las ideas y añade más. */
  | 'more';

export type AnalysisOptions = {
  mode: AnalysisMode;
  /** 0-4, solo para `replace`. */
  sensitivityLevel?: number;
  signal?: AbortSignal;
  onProgress?: (progress: IdeaProgress) => void;
};

export type AnalysisOutcome =
  | { status: 'ok'; ideas: Idea[]; added: number }
  | { status: 'noTranscript' | 'noTimings' | 'empty' | 'noCues' };

export async function runAnalysis(
  projectId: string,
  options: AnalysisOptions,
): Promise<AnalysisOutcome> {
  const project = await getProject(projectId);
  if (!project) throw new NotFoundError(projectId);

  const stored = await getStoredTranscript(projectId);
  let transcript = stored?.parsed;
  if (!transcript && stored?.raw) {
    // Quedó guardado el texto pero no se llegó a interpretar (por ejemplo, se cerró la pestaña a medias).
    const parsed = parseTranscript(stored.raw.text);
    if (!parsed.ok) return { status: parsed.error };
    transcript = parsed.transcript;
    await saveTranscript(projectId, { parsed: transcript });
  }
  if (!transcript) return { status: 'noTranscript' };

  const existing = await listIdeas(projectId);
  const keep = options.mode === 'more' ? existing : existing.filter((idea) => !isUntouched(idea));
  const settings: ProjectSettings = project.settings;
  const { maxIdeasPerProject } = getLimits();
  const room = Math.max(0, maxIdeasPerProject - keep.length);

  // Cuántas ideas NUEVAS hacen falta.
  const wanted =
    options.mode === 'more'
      ? Math.max(3, Math.ceil(existing.filter((i) => i.status !== 'discarded').length * 0.5))
      : Math.max(
          0,
          targetCount(transcript.duration, {
            count: settings.ideaCount,
            sensitivityLevel: options.sensitivityLevel,
            maxIdeas: maxIdeasPerProject,
          }) - keep.length,
        );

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
          signal: options.signal,
          onProgress: options.onProgress,
        })
      : [];

  if (options.signal?.aborted) throw new DOMException('Análisis cancelado', 'AbortError');
  const all = [...keep, ...fresh];
  await replaceIdeas(projectId, all);
  if (all.length > 0 && project.stage !== 'done')
    await updateProject(projectId, { stage: 'ideated' });
  return { status: 'ok', ideas: all, added: fresh.length };
}
