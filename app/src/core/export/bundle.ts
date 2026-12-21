// Qué archivos salen de una exportación y con qué contenido. Puro: la página decide si los baja sueltos o en un ZIP.
//
// Estructura (las carpetas solo existen dentro del ZIP; sueltos, cada archivo baja con su nombre):
//   linea-de-tiempo/<secuencia>.xml | .edl
//   subtitulos/<clip>.srt | .vtt   (+ <proyecto>_secuencia.srt si es una sola secuencia)
//   <proyecto>.tijo.json
//   <proyecto>.csv
//   LEEME.txt                      (la guía corta de importación, en el idioma de la interfaz)

import type { FlatWord } from '../sentences';
import type { ExportFormat, SourceKind } from '../types';
import { buildCsv, type CsvHeaders } from './csv';
import { buildEdl } from './edl';
import { buildFcp7Xml } from './fcp7xml';
import type { ExportPlan } from './plan';
import { clipCues, sequenceCues, toSrt, toVtt } from './subtitles';

export type { ExportFormat };

export type ExportFile = {
  /** Ruta dentro del ZIP. */
  path: string;
  /** Nombre al bajarlo suelto. */
  name: string;
  content: string;
  mime: string;
};

export type BundleInput = {
  plan: ExportPlan;
  formats: ReadonlySet<ExportFormat>;
  source: { fileName: string; kind: SourceKind; duration: number; width?: number; height?: number };
  /** Palabras de la transcripción (vacío si no hay: no salen subtítulos). */
  words: readonly FlatWord[];
  /** El contenido del `.tijo.json`, ya armado (con `buildProjectFile`). */
  projectJson?: unknown;
  csvHeaders: CsvHeaders;
  readme?: string;
  /** Nombre base para el JSON, el CSV y el SRT de secuencia (sin extensión). */
  baseName: string;
};

const file = (folder: string, name: string, content: string, mime: string): ExportFile => ({
  path: folder ? `${folder}/${name}` : name,
  name,
  content,
  mime,
});

export function buildBundle(input: BundleInput): ExportFile[] {
  const { plan, formats } = input;
  const files: ExportFile[] = [];
  const timeline = 'linea-de-tiempo';

  for (const sequence of plan.sequences) {
    if (formats.has('fcp7xml'))
      files.push(
        file(
          timeline,
          `${sequence.fileName}.xml`,
          buildFcp7Xml(plan, sequence, input.source),
          'application/xml',
        ),
      );
    if (formats.has('edl'))
      files.push(
        file(
          timeline,
          `${sequence.fileName}.edl`,
          buildEdl(plan, sequence, input.source),
          'text/plain',
        ),
      );
  }

  if (input.words.length > 0) {
    for (const clip of plan.clips) {
      const cues = clipCues(input.words, clip, plan.rate);
      if (cues.length === 0) continue;
      if (formats.has('srt'))
        files.push(file('subtitulos', `${clip.name}.srt`, toSrt(cues), 'application/x-subrip'));
      if (formats.has('vtt'))
        files.push(file('subtitulos', `${clip.name}.vtt`, toVtt(cues), 'text/vtt'));
    }
    const single = plan.settings.sequenceMode === 'single' ? plan.sequences[0] : undefined;
    if (single && formats.has('srt') && plan.clips.length > 1) {
      const cues = sequenceCues(input.words, single, plan.rate);
      if (cues.length > 0)
        files.push(
          file(
            'subtitulos',
            `${input.baseName}_secuencia.srt`,
            toSrt(cues),
            'application/x-subrip',
          ),
        );
    }
  }

  if (formats.has('json') && input.projectJson !== undefined)
    files.push(
      file(
        '',
        `${input.baseName}.tijo.json`,
        `${JSON.stringify(input.projectJson, null, 2)}\n`,
        'application/json',
      ),
    );
  if (formats.has('csv'))
    files.push(
      file('', `${input.baseName}.csv`, buildCsv(plan.clips, input.csvHeaders), 'text/csv'),
    );
  if (input.readme && files.length > 0)
    files.push(file('', 'LEEME.txt', input.readme, 'text/plain'));
  return files;
}

/** Bytes de un ZIP con estos archivos. fflate se carga solo al exportar. */
export async function zipFiles(files: readonly ExportFile[]): Promise<Uint8Array> {
  const { strToU8, zipSync } = await import('fflate');
  const entries: Record<string, Uint8Array> = {};
  for (const entry of files) entries[entry.path] = strToU8(entry.content);
  return zipSync(entries, { level: 6 });
}
