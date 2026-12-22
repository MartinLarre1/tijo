// Formato `.tijo.json`: exportar e importar un proyecto. Puro (sin DOM ni IndexedDB) y validado con zod.
// Documentado en docs/FORMATO_PROYECTO.md. Un archivo NUNCA lleva: el video, el audio, rutas locales,
// el identificador del archivo enlazado ni claves de API.

import { z } from './zod';
import {
  CAPTION_STYLES,
  CROP_MODES,
  CROP_RATIOS,
  EXPORT_FORMATS,
  FRAME_RATES,
  IDEAS_MODES,
  IDEA_ORIGINS,
  IDEA_STATUSES,
  IDEA_STYLES,
  PROJECT_STAGES,
  RENDER_MODES,
  SEQUENCE_MODES,
  SOURCE_KINDS,
  TRANSCRIPTION_ENGINES,
  type FrameRate,
  type Idea,
  type Project,
  type StoredTranscript,
} from './types';

export const PROJECT_FILE_FORMAT = 'tijo-project';
/** Versión del archivo. Se sube cuando cambia su forma; los archivos más nuevos que la app se rechazan. */
export const PROJECT_FILE_VERSION = 1;

const seconds = z.number().min(0);

const wordSchema = z.object({
  text: z.string().max(200),
  start: seconds,
  end: seconds,
  confidence: z.number().min(0).max(1).optional(),
});

const segmentSchema = z.object({
  id: z.string().min(1).max(100),
  start: seconds,
  end: seconds,
  text: z.string().max(5000),
  words: z.array(wordSchema).max(2000),
  speaker: z.string().max(100).optional(),
});

const transcriptSchema = z.object({
  language: z.string().max(20),
  duration: seconds,
  segments: z.array(segmentSchema).max(50_000),
  provider: z.string().max(100),
  createdAt: z.string().max(40),
  wordTimings: z.enum(['exact', 'estimated']).optional(),
});

const rawTranscriptSchema = z.object({
  text: z.string().max(5_000_000),
  format: z.enum(['srt', 'vtt', 'txt']),
  fileName: z.string().max(260).optional(),
});

const storedTranscriptSchema = z.object({
  raw: rawTranscriptSchema.optional(),
  parsed: transcriptSchema.optional(),
});

const sourceSchema = z.object({
  kind: z.enum(SOURCE_KINDS),
  fileName: z.string().max(260),
  size: seconds,
  duration: seconds,
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  fps: z.number().positive().optional(),
});

const projectSettingsSchema = z.object({
  language: z.string().max(20),
  minLen: z.number().min(1).max(600),
  maxLen: z.number().min(1).max(600),
  style: z.enum(IDEA_STYLES),
  mode: z.enum(IDEAS_MODES),
  engine: z.enum(TRANSCRIPTION_ENGINES),
  ideaCount: z.union([z.literal('auto'), z.number().int().min(1).max(200)]),
});

const projectSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  createdAt: z.string().max(40),
  updatedAt: z.string().max(40),
  schemaVersion: z.number().int().min(1),
  source: sourceSchema,
  settings: projectSettingsSchema,
  stage: z.enum(PROJECT_STAGES),
  exportSettings: z
    .object({
      fps: z
        .number()
        .refine((fps) => (FRAME_RATES as readonly number[]).includes(fps))
        .transform((fps) => fps as FrameRate)
        .optional(),
      width: z.union([z.literal(1080), z.literal(720)]),
      template: z.string().max(200),
      sequenceMode: z.enum(SEQUENCE_MODES),
      handles: z.number().min(0).max(10),
      formats: z.array(z.enum(EXPORT_FORMATS)).max(EXPORT_FORMATS.length),
      render: z.object({ mode: z.enum(RENDER_MODES), captions: z.boolean() }).optional(),
    })
    .optional(),
});

const clipEditsSchema = z
  .object({
    start: seconds,
    end: seconds,
    crop: z.object({
      mode: z.enum(CROP_MODES),
      x: z.number(),
      ratio: z.enum(CROP_RATIOS),
    }),
    captions: z.object({
      style: z.enum(CAPTION_STYLES),
      fontSize: z.number().positive(),
      position: z.number(),
      lines: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      textOverrides: z.record(z.string(), z.string()).optional(),
    }),
    hookText: z.string().max(500).optional(),
  })
  .refine((edits) => edits.end > edits.start, 'edits: end debe ser mayor que start');

const ideaSchema = z.object({
  id: z.string().min(1).max(100),
  start: seconds,
  end: seconds,
  title: z.string().max(300),
  suggestedTitle: z.string().max(300).optional(),
  hook: z.string().max(1000),
  why: z.array(z.string().max(500)).max(20),
  tags: z.array(z.string().max(60)).max(30),
  score: z.number().min(0).max(100),
  scoreBreakdown: z.record(z.string(), z.number()).optional(),
  status: z.enum(IDEA_STATUSES),
  favorite: z.boolean().optional(),
  edits: clipEditsSchema.optional(),
  origin: z.enum(IDEA_ORIGINS),
  exportOrder: z.number().int().min(0).max(100000).optional(),
});

export const projectFileSchema = z.object({
  format: z.literal(PROJECT_FILE_FORMAT),
  schemaVersion: z.number().int().min(1),
  exportedAt: z.string().max(40),
  appVersion: z.string().max(50).optional(),
  project: projectSchema,
  transcript: storedTranscriptSchema.nullable(),
  ideas: z.array(ideaSchema).max(5000),
});

export type TijoProjectFile = z.infer<typeof projectFileSchema>;

export type ProjectFileError =
  | { code: 'notAProjectFile' }
  | { code: 'newerVersion'; fileVersion: number }
  | { code: 'invalid'; issues: string[] };

export type ParseResult =
  { ok: true; file: TijoProjectFile } | { ok: false; error: ProjectFileError };

/** Valida un JSON ya leído. No lanza: devuelve qué salió mal para que la interfaz lo explique. */
export function parseProjectFile(json: unknown): ParseResult {
  if (
    typeof json !== 'object' ||
    json === null ||
    (json as { format?: unknown }).format !== PROJECT_FILE_FORMAT
  ) {
    return { ok: false, error: { code: 'notAProjectFile' } };
  }
  const version = (json as { schemaVersion?: unknown }).schemaVersion;
  if (typeof version === 'number' && version > PROJECT_FILE_VERSION) {
    return { ok: false, error: { code: 'newerVersion', fileVersion: version } };
  }
  const result = projectFileSchema.safeParse(json);
  if (!result.success) {
    const issues = result.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join('.') || '(raíz)'}: ${issue.message}`);
    return { ok: false, error: { code: 'invalid', issues } };
  }
  return { ok: true, file: result.data };
}

export type BuildFileInput = {
  project: Project;
  transcript: StoredTranscript | null;
  ideas: Idea[];
  appVersion?: string;
  exportedAt: string;
};

/** Arma el contenido del `.tijo.json`. Quita todo lo que no debe salir del navegador. */
export function buildProjectFile(input: BuildFileInput): TijoProjectFile {
  const { handleKey: _handleKey, ...source } = input.project.source;
  const transcript = input.transcript
    ? {
        ...(input.transcript.raw ? { raw: input.transcript.raw } : {}),
        ...(input.transcript.parsed ? { parsed: input.transcript.parsed } : {}),
      }
    : null;
  return {
    format: PROJECT_FILE_FORMAT,
    schemaVersion: PROJECT_FILE_VERSION,
    exportedAt: input.exportedAt,
    ...(input.appVersion ? { appVersion: input.appVersion } : {}),
    project: { ...input.project, source },
    transcript,
    ideas: input.ideas.map(({ projectId: _projectId, ...idea }) => idea),
  };
}

export type PreparedImport = {
  project: Project;
  transcript: StoredTranscript | null;
  ideas: Idea[];
};

/**
 * Convierte un archivo validado en datos listos para guardar: identificadores NUEVOS (así importar dos
 * veces el mismo archivo no pisa nada) y sin archivo de video enlazado (hay que volver a elegirlo).
 */
export function prepareImport(
  file: TijoProjectFile,
  makeId: () => string,
  now: string,
): PreparedImport {
  const id = makeId();
  const project: Project = {
    ...file.project,
    id,
    updatedAt: now,
    source: { ...file.project.source },
  };
  const transcript: StoredTranscript | null = file.transcript
    ? { projectId: id, ...file.transcript }
    : null;
  const ideas: Idea[] = file.ideas.map((idea) => ({ ...idea, id: makeId(), projectId: id }));
  return { project, transcript, ideas };
}
