// Lectura del audio de un video por bloques, con mediabunny (WebCodecs). No carga el archivo entero: lee del
// `File` solo los trozos que necesita (`File.slice`), así un video de 2 GB no se mete en memoria.
//
// Es código del navegador (necesita WebCodecs para decodificar AAC, MP3, Opus...). Se usa desde `workers/audio.worker.ts`.
// Los pasos matemáticos (mezcla a mono, remuestreo, energía) viven en `core/` y están probados por separado.

import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny';
import type { AudioBlock } from '@/core/audio-blocks';
import { energyFrames } from '@/core/audio-energy';
import { mixToMono } from '@/core/pcm';
import { resample } from '@/core/resample';
import { AudioReadError } from './errors';
import type { MediaInfo } from './protocol';

/** Whisper trabaja a 16 kHz, mono. */
export const TARGET_SAMPLE_RATE = 16000;

export type ExtractedBlock = {
  /** Audio mono a 16 kHz que cubre [block.start, block.end). */
  pcm: Float32Array;
  /** Energía (dBFS cada 0,1 s) SOLO del núcleo del bloque [block.coreStart, block.coreEnd). */
  energy: Float32Array;
};

export type OpenedMedia = {
  info: MediaInfo;
  readBlock(block: AudioBlock, signal?: AbortSignal): Promise<ExtractedBlock>;
  close(): void;
};

/** Cuántos paquetes de video se miran para estimar los fotogramas por segundo. */
const FPS_PACKETS = 120;

export async function openMedia(file: Blob): Promise<OpenedMedia> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const audioTrack = await input.getPrimaryAudioTrack();
    if (!audioTrack) throw new AudioReadError('noAudio');
    if (!(await audioTrack.canDecode())) {
      throw new AudioReadError('cannotDecode', (await audioTrack.getCodec()) ?? 'desconocido');
    }

    const [duration, sampleRate, channels, audioCodec] = await Promise.all([
      audioTrack.computeDuration(),
      audioTrack.getSampleRate(),
      audioTrack.getNumberOfChannels(),
      audioTrack.getCodec(),
    ]);

    const info: MediaInfo = { duration, audioCodec, sampleRate, channels };
    const videoTrack = await input.getPrimaryVideoTrack();
    if (videoTrack) {
      info.width = await videoTrack.getDisplayWidth();
      info.height = await videoTrack.getDisplayHeight();
      try {
        const stats = await videoTrack.computePacketStats(FPS_PACKETS);
        if (stats.averagePacketRate > 0) info.fps = Math.round(stats.averagePacketRate * 100) / 100;
      } catch {
        // Los fotogramas por segundo son un dato extra: si no se pueden medir, se sigue sin ellos.
      }
    }

    const sink = new AudioSampleSink(audioTrack);

    return {
      info,
      async readBlock(block, signal) {
        const length = Math.ceil((block.end - block.start) * sampleRate);
        // El audio se coloca por su marca de tiempo (no "a continuación del anterior"): si faltan muestras o
        // la pista empieza tarde, queda silencio en ese hueco y los tiempos no se corren (no hay deriva).
        const mono = new Float32Array(length);
        for await (const sample of sink.samples(block.start, block.end)) {
          try {
            if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
            const frames = sample.numberOfFrames;
            const planes: Float32Array[] = [];
            for (let channel = 0; channel < sample.numberOfChannels; channel += 1) {
              const plane = new Float32Array(frames);
              sample.copyTo(plane, { planeIndex: channel, format: 'f32-planar' });
              planes.push(plane);
            }
            const mixed = mixToMono(planes);
            const offset = Math.round((sample.timestamp - block.start) * sampleRate);
            const from = Math.max(0, -offset);
            const to = Math.min(frames, length - offset);
            for (let i = from; i < to; i += 1) mono[offset + i] = mixed[i] ?? 0;
          } finally {
            sample.close();
          }
        }

        const pcm = resample(mono, sampleRate, TARGET_SAMPLE_RATE);
        const coreFrom = Math.round((block.coreStart - block.start) * TARGET_SAMPLE_RATE);
        const coreTo = Math.min(
          pcm.length,
          Math.round((block.coreEnd - block.start) * TARGET_SAMPLE_RATE),
        );
        return { pcm, energy: energyFrames(pcm.subarray(coreFrom, coreTo), TARGET_SAMPLE_RATE) };
      },
      close() {
        input.dispose();
      },
    };
  } catch (error) {
    input.dispose();
    if (error instanceof AudioReadError) throw error;
    throw new AudioReadError('unreadable', error instanceof Error ? error.message : String(error));
  }
}
