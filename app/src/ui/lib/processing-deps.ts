// Las piezas reales del procesamiento: el worker que lee el audio y el motor de transcripción elegido.
// Van aparte de `storage/processing.ts` para que esa lógica se pruebe con dobles y no arrastre los workers.

import { openMediaInWorker } from '@/audio/client';
import { REMOTE_TRANSCRIPTION, type RemoteTranscription } from '@/core/settings';
import { isEngineAvailable, type TranscriptionEngine } from '@/core/types';
import { LocalWhisper } from '@/providers/transcription/local-whisper';
import { RemoteWhisper } from '@/providers/transcription/remote-whisper';
import { getSettings } from '@/storage/db';
import type { ProcessingDeps } from '@/storage/processing';

export const remoteService = (engine: TranscriptionEngine): RemoteTranscription | null =>
  REMOTE_TRANSCRIPTION.find((service) => service === engine) ?? null;

export const realProcessingDeps: ProcessingDeps = {
  openMedia: openMediaInWorker,
  async createProvider(engine) {
    const service = remoteService(engine);
    if (!service) return LocalWhisper.forEngine(engine);
    if (!isEngineAvailable(engine)) return null;
    const { apiKeys, remoteAudioConfirmed } = await getSettings();
    const apiKey = apiKeys[service];
    // La pantalla pide la confirmación antes de empezar; esto es la última barrera: sin ella no sale audio.
    return apiKey && remoteAudioConfirmed[service] ? new RemoteWhisper(service, { apiKey }) : null;
  },
};
