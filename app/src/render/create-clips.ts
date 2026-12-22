// Crea los MP4 de una lista de clips, de a uno. No sabe nada de la pantalla: avisa con funciones.

import { buildCaptions, captionLayout } from '@/core/captions';
import { clipRange, OUTPUT_SIZES } from '@/core/clip';
import type { Size } from '@/core/crop';
import type { PlannedClip } from '@/core/export/plan';
import { buildAss } from '@/core/render/ass';
import type { FlatWord } from '@/core/sentences';
import type { FrameRate, OutputWidth, RenderMode } from '@/core/types';
import { renderClip, RenderError } from './engine';
import { loadTextMeasure } from './measure';

export type ClipOptions = {
  file: File;
  picture: Size;
  fps: FrameRate;
  width: OutputWidth;
  mode: RenderMode;
  /** Vacío = sin subtítulos. */
  words: readonly FlatWord[];
};

export type ClipResult =
  { status: 'done'; blob: Blob; took: number } | { status: 'error'; details: string };

export type BatchProgress = {
  /** Parte del lote ya hecha, de 0 a 1 (según la duración de los clips). */
  fraction: number;
  /** Segundos que faltan; null hasta tener con qué estimarlo. */
  remaining: number | null;
};

export type ClipEvents = {
  signal: AbortSignal;
  onDownload: (loaded: number, total: number) => void;
  onProgress: (clip: PlannedClip, fraction: number, batch: BatchProgress) => void;
  onResult: (clip: PlannedClip, result: ClipResult) => void;
};

export const clipLength = (clip: PlannedClip): number => {
  const range = clipRange(clip.idea);
  return range.end - range.start;
};

/** Los subtítulos de un clip, con sus correcciones de texto. */
export function clipCaptions({ idea, edits }: PlannedClip, words: readonly FlatWord[]) {
  if (words.length === 0) return [];
  const { captions } = edits;
  return buildCaptions(words, clipRange(idea), captionLayout(captions), captions.textOverrides);
}

async function createClip(
  clip: PlannedClip,
  options: ClipOptions,
  callbacks: Parameters<typeof renderClip>[3],
): Promise<Blob> {
  const { edits } = clip;
  const range = clipRange(clip.idea);
  const { file, words, ...rest } = options;
  const ass =
    options.mode === 'precise'
      ? buildAss({
          range,
          size: OUTPUT_SIZES[edits.crop.ratio],
          captions: edits.captions,
          cues: clipCaptions(clip, words).flatMap((block) => block.cues),
          hookText: edits.hookText,
          measure: await loadTextMeasure(edits.hookText ?? ''),
        })
      : null;
  return (await renderClip(file, { ...rest, range, crop: edits.crop }, ass, callbacks)).blob;
}

/** Un clip que falla no frena a los demás. Al cancelar rechaza con el motivo de la señal. */
export async function createClips(
  clips: readonly PlannedClip[],
  options: ClipOptions,
  { signal, onDownload, onProgress, onResult }: ClipEvents,
): Promise<void> {
  const total = clips.reduce((sum, clip) => sum + clipLength(clip), 0);
  /** Se cuenta solo el tiempo de trabajo: la descarga del principio no dice nada de lo que falta. */
  let worked = 0;
  let before = 0;
  for (const clip of clips) {
    const length = clipLength(clip);
    const startedAt = performance.now();
    let firstProgressAt = startedAt;
    const report = (seconds: number) => {
      if (signal.aborted) return;
      if (seconds === 0) firstProgressAt = performance.now();
      const done = Math.min(seconds, length);
      const spent = worked + (performance.now() - firstProgressAt) / 1000;
      const fraction = (before + done) / total;
      onProgress(clip, done / length, {
        fraction,
        remaining: fraction > 0.03 ? spent * (1 / fraction - 1) : null,
      });
    };
    report(0);
    try {
      const blob = await createClip(clip, options, {
        signal,
        onDownload: (loaded, size) => {
          onDownload(loaded, size);
          if (loaded === size) report(0);
        },
        onProgress: report,
      });
      onResult(clip, { status: 'done', blob, took: (performance.now() - startedAt) / 1000 });
    } catch (error) {
      signal.throwIfAborted();
      const reason = error instanceof Error ? error.message : String(error);
      const details = error instanceof RenderError ? `${reason}\n${error.log}` : reason;
      onResult(clip, { status: 'error', details });
    }
    before += length;
    worked += (performance.now() - firstProgressAt) / 1000;
  }
}
