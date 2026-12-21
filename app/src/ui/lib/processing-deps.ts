// Las piezas reales del procesamiento: el worker que lee el audio y el motor de Whisper en el navegador.
// Van aparte de `storage/processing.ts` para que esa lógica se pruebe con dobles y no arrastre los workers.

import { openMediaInWorker } from '@/audio/client';
import { LocalWhisper } from '@/providers/transcription/local-whisper';
import type { ProcessingDeps } from '@/storage/processing';

export const realProcessingDeps: ProcessingDeps = {
  openMedia: openMediaInWorker,
  createProvider: (engine) => LocalWhisper.forEngine(engine),
};
