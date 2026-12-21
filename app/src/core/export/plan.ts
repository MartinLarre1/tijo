// Qué se exporta y dónde cae cada clip, en cuadros. Puro. Todos los exportadores de línea de tiempo (EDL, XML) y los
// subtítulos parten de este plan, así los tiempos coinciden entre formatos.
//
// Reglas:
// - El tramo de cada clip es `clipRange(idea)` (incluye el recorte del editor) más los "handles" pedidos, sin salirse
//   del video. Los cuadros de entrada y salida se redondean UNA vez y la línea de tiempo se acumula en cuadros, así no
//   hay huecos, solapes ni deriva.
// - La salida es exclusiva, como en EDL y en el XML de Final Cut 7: un clip ocupa [in, out).
// - "Una secuencia": todos los clips seguidos en una secuencia vertical 9:16; el formato de cada clip (1:1, 4:5) solo
//   se respeta en "una secuencia por clip".

import { clipRange, editsOf, OUTPUT_SIZES } from '../clip';
import { slugify } from '../format';
import { framesToSeconds, rateOf, secondsToFrames, type FrameRate, type Rate } from '../timecode';
import type { ClipEdits, Idea, OutputWidth, ProjectSource, SequenceMode } from '../types';

export const DEFAULT_TEMPLATE = '{proyecto}_{n}_{titulo}';
export const MAX_HANDLES_SECONDS = 10;

export type PlanSettings = {
  fps: FrameRate;
  width: OutputWidth;
  /** Plantilla de nombres: {proyecto}, {n}, {titulo}. */
  template: string;
  sequenceMode: SequenceMode;
  /** Segundos extra antes y después de cada clip (0 a 10). */
  handles: number;
};

export type PlannedClip = {
  /** 1, 2, 3… en el orden de la cola. */
  n: number;
  idea: Idea;
  edits: ClipEdits;
  /** Nombre de archivo sin extensión, único dentro de la exportación. */
  name: string;
  /** Primer cuadro (incluido) y último (excluido) del video original, con handles. */
  srcIn: number;
  srcOut: number;
};

export type SequenceItem = { clip: PlannedClip; recIn: number; recOut: number };

export type PlannedSequence = {
  name: string;
  /** Nombre de archivo sin extensión. */
  fileName: string;
  width: number;
  height: number;
  /** Formato con el que se encuadran los clips de esta secuencia. */
  ratio: ClipEdits['crop']['ratio'];
  items: SequenceItem[];
  /** Cuadros en total. */
  duration: number;
};

export type ExportPlan = {
  rate: Rate;
  settings: PlanSettings;
  clips: PlannedClip[];
  sequences: PlannedSequence[];
};

/** Lo que hace falta saber del proyecto. */
export type PlanInput = {
  projectName: string;
  source: Pick<ProjectSource, 'kind' | 'fileName' | 'duration'>;
  /** Duración real a usar (la del video, o la de la transcripción si es un proyecto sin video). */
  duration: number;
  /** Las ideas de la cola, ya en orden. */
  ideas: readonly Idea[];
  settings: PlanSettings;
};

/** Parte de un nombre de archivo: letras sin tilde, números y guiones (seguro en Windows, macOS y Linux). */
const part = (text: string, fallback: string) =>
  slugify(text, fallback).slice(0, 40).replace(/-+$/, '');

/** Aplica la plantilla de nombres. Lo que no es {proyecto}, {n} o {titulo} se limpia igual que el resto. */
export function fileNameFor(
  template: string,
  values: { project: string; n: number; title: string },
): string {
  const tokens: Record<string, string> = {
    proyecto: part(values.project, 'proyecto'),
    project: part(values.project, 'project'),
    n: String(values.n).padStart(2, '0'),
    titulo: part(values.title, 'clip'),
    title: part(values.title, 'clip'),
  };
  const filled = (template.trim() || DEFAULT_TEMPLATE).replace(
    /\{(\w+)\}|([^{}]+)/g,
    (_, token: string | undefined, text: string | undefined) =>
      token !== undefined ? (tokens[token] ?? '') : (text ?? '').replace(/[^A-Za-z0-9_-]+/g, '-'),
  );
  const clean = filled.replace(/[-_]{2,}/g, (run) => run[0] ?? '-').replace(/^[-_]+|[-_]+$/g, '');
  return clean.slice(0, 100).replace(/[-_]+$/, '') || (tokens.n ?? 'clip');
}

/** Evita que dos archivos se llamen igual (dentro de un ZIP, el segundo pisaría al primero). */
export function uniqueNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    let candidate = name;
    for (let k = 2; used.has(candidate.toLowerCase()); k += 1) candidate = `${name}-${k}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

export function planExport(input: PlanInput): ExportPlan {
  const { settings } = input;
  const rate = rateOf(settings.fps);
  const handles = Math.min(MAX_HANDLES_SECONDS, Math.max(0, settings.handles));
  const lastFrame = Math.max(1, secondsToFrames(input.duration, rate));

  const names = uniqueNames(
    input.ideas.map((idea, i) =>
      fileNameFor(settings.template, { project: input.projectName, n: i + 1, title: idea.title }),
    ),
  );
  const clips: PlannedClip[] = input.ideas.map((idea, i) => {
    const range = clipRange(idea);
    const srcIn = Math.min(
      lastFrame - 1,
      secondsToFrames(Math.max(0, range.start - handles), rate),
    );
    const srcOut = Math.max(
      srcIn + 1,
      Math.min(lastFrame, secondsToFrames(range.end + handles, rate)),
    );
    return {
      n: i + 1,
      idea,
      edits: editsOf(idea, input.duration),
      name: names[i] ?? `clip-${i + 1}`,
      srcIn,
      srcOut,
    };
  });

  const sequenceOf = (
    items: PlannedClip[],
    name: string,
    fileName: string,
    ratio: ClipEdits['crop']['ratio'],
  ): PlannedSequence => {
    let cursor = 0;
    const placed = items.map((clip) => {
      const recIn = cursor;
      cursor += clip.srcOut - clip.srcIn;
      return { clip, recIn, recOut: cursor };
    });
    const size = OUTPUT_SIZES[ratio];
    const height = Math.round((size.height * settings.width) / size.width / 2) * 2;
    return {
      name,
      fileName,
      width: settings.width,
      height,
      ratio,
      items: placed,
      duration: cursor,
    };
  };

  const projectFile = part(input.projectName, 'proyecto');
  const sequences =
    settings.sequenceMode === 'single'
      ? clips.length > 0
        ? [sequenceOf(clips, input.projectName, projectFile, '9:16')]
        : []
      : clips.map((clip) => sequenceOf([clip], clip.idea.title, clip.name, clip.edits.crop.ratio));
  return { rate, settings: { ...settings, handles }, clips, sequences };
}

/**
 * Dónde empieza un clip del plan en segundos del video original (con handles). Los subtítulos se cuentan desde
 * aquí, así coinciden con el clip tal como queda en la línea de tiempo.
 */
export const clipStartSeconds = (clip: PlannedClip, rate: Rate): number =>
  framesToSeconds(clip.srcIn, rate);

export const clipEndSeconds = (clip: PlannedClip, rate: Rate): number =>
  framesToSeconds(clip.srcOut, rate);
