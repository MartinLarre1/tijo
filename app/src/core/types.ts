// Tipos del dominio de Tijo. Sin React ni DOM. Son el contrato de lo que se guarda en IndexedDB y de lo
// que se exporta en `.tijo.json` (documentado en docs/FORMATO_PROYECTO.md).

// ---------- Transcripción ----------

export type Word = { text: string; start: number; end: number; confidence?: number };

export type Segment = {
  id: string;
  start: number;
  end: number;
  text: string;
  words: Word[];
  speaker?: string;
};

export type Transcript = {
  language: string;
  duration: number;
  segments: Segment[];
  provider: string;
  createdAt: string;
  /**
   * Cómo se obtuvieron los tiempos de cada palabra: 'exact' (los dio el motor de transcripción) o
   * 'estimated' (se repartieron dentro de cada cue de un SRT/VTT importado). Ausente = 'exact'.
   */
  wordTimings?: 'exact' | 'estimated';
};

/** Transcripción pegada o importada tal cual, antes de interpretarla (ver `parseTranscript` en transcript-parse.ts). */
export type RawTranscript = {
  text: string;
  format: 'srt' | 'vtt' | 'txt';
  fileName?: string;
};

/** Lo que se guarda por proyecto: el texto original y/o la transcripción ya interpretada. */
export type StoredTranscript = {
  projectId: string;
  raw?: RawTranscript;
  parsed?: Transcript;
};

// ---------- Proyecto ----------

/** Versión actual del esquema de `Project`. Se sube al cambiar su forma y se escribe una migración. */
export const PROJECT_SCHEMA_VERSION = 1;

export const PROJECT_STAGES = ['created', 'audio', 'transcribed', 'ideated', 'done'] as const;
export const SOURCE_KINDS = ['video', 'audio', 'transcript'] as const;
export const IDEA_STYLES = ['auto', 'didactic', 'fun', 'opinion', 'stories'] as const;
export const IDEAS_MODES = ['ai', 'heuristic'] as const;
export const TRANSCRIPTION_ENGINES = ['local-tiny', 'local-base', 'groq', 'openai'] as const;

/** Motores con fecha de cierre anunciada por su proveedor: desde ese día no se ofrecen más. */
const ENGINE_RETIREMENT: Partial<Record<(typeof TRANSCRIPTION_ENGINES)[number], string>> = {
  // `whisper-1`. Su reemplazo no da tiempos por palabra (verificado el 2026-12-22).
  openai: '2027-02-26',
};

export function isEngineAvailable(engine: TranscriptionEngine, today = new Date()): boolean {
  const retirement = ENGINE_RETIREMENT[engine];
  return !retirement || today.toISOString().slice(0, 10) < retirement;
}

/** Los motores que se pueden elegir hoy. */
export const availableEngines = (today = new Date()): TranscriptionEngine[] =>
  TRANSCRIPTION_ENGINES.filter((engine) => isEngineAvailable(engine, today));

export type ProjectStage = (typeof PROJECT_STAGES)[number];
export type SourceKind = (typeof SOURCE_KINDS)[number];
export type IdeaStyle = (typeof IDEA_STYLES)[number];
export type IdeasMode = (typeof IDEAS_MODES)[number];
export type TranscriptionEngine = (typeof TRANSCRIPTION_ENGINES)[number];

export type ProjectSource = {
  kind: SourceKind;
  fileName: string;
  size: number;
  duration: number;
  width?: number;
  height?: number;
  fps?: number;
  /** Clave del `FileSystemFileHandle` guardado en IndexedDB (solo si el navegador lo permite). */
  handleKey?: string;
};

export type ProjectSettings = {
  /** 'auto' o un código de idioma ("es", "en"...). */
  language: string;
  minLen: number;
  maxLen: number;
  style: IdeaStyle;
  mode: IdeasMode;
  engine: TranscriptionEngine;
  /** Cantidad aproximada de ideas, o 'auto'. */
  ideaCount: number | 'auto';
};

// ---------- Exportación ----------

export const FRAME_RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60] as const;
export const EXPORT_FORMATS = ['fcp7xml', 'edl', 'srt', 'vtt', 'json', 'csv'] as const;
export const SEQUENCE_MODES = ['single', 'perClip'] as const;
export const OUTPUT_WIDTHS = [1080, 720] as const;
export const RENDER_MODES = ['precise', 'fast'] as const;

export type FrameRate = (typeof FRAME_RATES)[number];
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export type SequenceMode = (typeof SEQUENCE_MODES)[number];
export type OutputWidth = (typeof OUTPUT_WIDTHS)[number];
export type RenderMode = (typeof RENDER_MODES)[number];

/** Lo último que se eligió en la pantalla de exportación de un proyecto. */
export type ExportSettings = {
  /** Solo si la persona la eligió; si no, se usa la detectada en el video. */
  fps?: FrameRate;
  width: OutputWidth;
  /** Plantilla de nombres de archivo: {proyecto}, {n}, {titulo}. */
  template: string;
  sequenceMode: SequenceMode;
  /** Segundos extra antes y después de cada clip (0 a 10). */
  handles: number;
  formats: ExportFormat[];
  /** Clips MP4. Ausente = preciso y con subtítulos. */
  render?: { mode: RenderMode; captions: boolean };
};

export type Project = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
  source: ProjectSource;
  settings: ProjectSettings;
  stage: ProjectStage;
  exportSettings?: ExportSettings;
};

/** Lo necesario para crear un proyecto; el resto (id, fechas, etapa) lo pone el almacenamiento. */
export type NewProjectInput = {
  name: string;
  source: Omit<ProjectSource, 'handleKey'>;
  settings: ProjectSettings;
};

// ---------- Ideas y edición de clips ----------

export const CAPTION_STYLES = ['clean', 'highlight', 'karaoke'] as const;
export const CROP_MODES = ['center', 'manual', 'contain'] as const;
export const CROP_RATIOS = ['9:16', '1:1', '4:5'] as const;
export const IDEA_STATUSES = ['new', 'favorite', 'selected', 'discarded'] as const;
export const IDEA_ORIGINS = ['heuristic', 'ai', 'manual'] as const;

export type ClipEdits = {
  start: number;
  end: number;
  crop: {
    mode: (typeof CROP_MODES)[number];
    x: number;
    ratio: (typeof CROP_RATIOS)[number];
  };
  captions: {
    style: (typeof CAPTION_STYLES)[number];
    fontSize: number;
    position: number;
    lines: 1 | 2 | 3;
    textOverrides?: Record<string, string>;
  };
  hookText?: string;
};

export type Idea = {
  id: string;
  projectId: string;
  start: number;
  end: number;
  title: string;
  /** Título que propuso la IA: sirve para saber si la persona lo cambió (ver `isUntouched`). */
  suggestedTitle?: string;
  hook: string;
  why: string[];
  tags: string[];
  score: number;
  scoreBreakdown?: Record<string, number>;
  status: (typeof IDEA_STATUSES)[number];
  /** Marca de favorita, independiente del estado (una idea puede ser favorita y estar en la cola de exportación). */
  favorite?: boolean;
  edits?: ClipEdits;
  origin: (typeof IDEA_ORIGINS)[number];
  /** Lugar en la cola de exportación (menor = antes). Sin valor, va después, por orden de inicio. */
  exportOrder?: number;
};
