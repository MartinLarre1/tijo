import { useEffect, useState } from 'react';
import { openMediaInWorker } from '@/audio/client';
import type { OpenedMedia } from '@/audio/extract';
import type { ClipRange } from '@/core/clip';
import { floatToInt16 } from '@/core/pcm';
import { blocksForRange, stitchBlocks, type AudioRegion } from '@/core/waveform';
import { getAudioBlock, getAudioMeta, type StoredAudio } from '@/storage/db';

export type ClipAudio =
  | { status: 'loading' | 'ready'; region?: AudioRegion }
  /** No hay de dónde sacar el audio (solo transcripción, o falta reconectar el video). */
  | { status: 'none'; region?: undefined }
  /** El archivo está, pero no se pudo leer su audio. */
  | { status: 'failed'; region?: undefined };

/** Lo que entrega el worker de audio (`TARGET_SAMPLE_RATE`; importarlo traería mediabunny a esta página). */
const WORKER_SAMPLE_RATE = 16000;
/** Espera antes de leer: mientras se acerca o se aleja la vista no vale la pena leer cada paso. */
const LOAD_DELAY_MS = 120;

type Media = { file: File; opened: OpenedMedia | null };

/**
 * El audio del tramo que se ve en la línea de tiempo. Si Tijo ya extrajo el audio de este video lo lee de la base;
 * si no (transcripción importada), lo saca del archivo solo para ese tramo, en un worker.
 */
export function useClipAudio(
  projectId: string,
  file: File | undefined,
  view: ClipRange,
  duration: number,
): ClipAudio {
  /** undefined: todavía no se sabe; null: no hay audio guardado completo. */
  const [stored, setStored] = useState<StoredAudio | null | undefined>(undefined);
  const [media, setMedia] = useState<Media | null>(null);
  const [region, setRegion] = useState<AudioRegion | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getAudioMeta(projectId)
      .then((meta) => (meta && meta.blocksDone >= meta.blockCount ? meta : null))
      .catch(() => null)
      .then((meta) => {
        if (!cancelled) setStored(meta);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  useEffect(() => {
    if (stored !== null || !file) return;
    let cancelled = false;
    let opened: OpenedMedia | null = null;
    openMediaInWorker(file).then(
      (result) => {
        if (cancelled) result.close();
        else {
          opened = result;
          setMedia({ file, opened });
        }
      },
      () => {
        if (!cancelled) setMedia({ file, opened: null });
      },
    );
    return () => {
      cancelled = true;
      opened?.close();
    };
  }, [stored, file]);

  const opened = media !== null && media.file === file ? media.opened : undefined;
  const { start, end } = view;

  useEffect(() => {
    if (!stored && !opened) return;
    const abort = new AbortController();
    const range = { start: Math.max(0, start), end: Math.min(duration, end) };

    async function load(): Promise<AudioRegion> {
      if (stored) {
        const blocks = await Promise.all(
          blocksForRange(stored, range).map(async (block) => ({
            block,
            pcm: (await getAudioBlock(projectId, block.index)) ?? new Int16Array(0),
          })),
        );
        return stitchBlocks(range, blocks, stored.sampleRate);
      }
      const block = { index: 0, coreStart: range.start, coreEnd: range.end, ...range };
      const read = await opened?.readBlock(block, abort.signal);
      return {
        start: range.start,
        sampleRate: WORKER_SAMPLE_RATE,
        pcm: floatToInt16(read?.pcm ?? new Float32Array(0)),
      };
    }

    const timer = setTimeout(() => {
      load().then(
        (loaded) => {
          if (abort.signal.aborted) return;
          setRegion(loaded);
          setFailed(false);
        },
        () => {
          if (!abort.signal.aborted) setFailed(true);
        },
      );
    }, LOAD_DELAY_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [stored, opened, projectId, start, end, duration]);

  if (stored === null && !file) return { status: 'none' };
  if (failed || opened === null) return { status: 'failed' };
  // Mientras llega el tramo nuevo se sigue viendo lo que ya se tenía.
  return region ? { status: 'ready', region } : { status: 'loading' };
}
