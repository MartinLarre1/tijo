// Worker que lee el audio de un video por bloques (ver `audio/extract.ts`). Corre aparte para que decodificar y
// remuestrear no congele la página. El archivo no se sube a ningún lado: se lee del `File` del propio equipo.

import { AudioReadError } from '@/audio/errors';
import { openMedia, type OpenedMedia } from '@/audio/extract';
import type { AudioEvent, AudioRequest } from '@/audio/protocol';

type WorkerScope = {
  postMessage(message: AudioEvent, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<AudioRequest>) => void): void;
};
const scope = self as unknown as WorkerScope;

let media: OpenedMedia | null = null;
const running = new Map<number, AbortController>();

function fail(id: number, error: unknown): void {
  const aborted = error instanceof DOMException && error.name === 'AbortError';
  scope.postMessage({
    type: 'error',
    id,
    reason: error instanceof AudioReadError ? error.reason : 'other',
    detail: error instanceof Error ? error.message : String(error),
    aborted,
  });
}

scope.addEventListener('message', (event) => {
  const request = event.data;
  switch (request.type) {
    case 'open': {
      media?.close();
      media = null;
      openMedia(request.file).then(
        (opened) => {
          media = opened;
          scope.postMessage({ type: 'opened', id: request.id, info: opened.info });
        },
        (error: unknown) => fail(request.id, error),
      );
      break;
    }
    case 'readBlock': {
      if (!media) {
        fail(request.id, new Error('No hay un archivo abierto'));
        break;
      }
      const controller = new AbortController();
      running.set(request.id, controller);
      media.readBlock(request.block, controller.signal).then(
        ({ pcm, energy }) => {
          running.delete(request.id);
          scope.postMessage({ type: 'block', id: request.id, pcm, energy }, [
            pcm.buffer,
            energy.buffer,
          ]);
        },
        (error: unknown) => {
          running.delete(request.id);
          fail(request.id, error);
        },
      );
      break;
    }
    case 'cancel':
      running.get(request.id)?.abort();
      break;
    case 'close':
      for (const controller of running.values()) controller.abort();
      media?.close();
      media = null;
      break;
  }
});
