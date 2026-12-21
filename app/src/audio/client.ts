// Cliente (en la página) del worker que lee el audio. Entrega lo mismo que `openMedia` de `extract.ts`, pero
// el trabajo pesado (decodificar, remuestrear, medir la energía) ocurre en el worker.

import { AudioReadError } from './errors';
import type { OpenedMedia } from './extract';
import type { AudioEvent, AudioRequest } from './protocol';

type Pending = { resolve: (event: AudioEvent) => void; reject: (error: Error) => void };

/** Abre un archivo en un worker nuevo. `close()` termina el worker y libera el archivo. */
export async function openMediaInWorker(file: Blob): Promise<OpenedMedia> {
  const worker = new Worker(new URL('../workers/audio.worker.ts', import.meta.url), {
    type: 'module',
  });
  const pending = new Map<number, Pending>();
  let nextId = 1;

  worker.addEventListener('message', (event: MessageEvent<AudioEvent>) => {
    const message = event.data;
    const waiting = pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id);
    if (message.type !== 'error') {
      waiting.resolve(message);
    } else if (message.aborted) {
      waiting.reject(new DOMException('Cancelado', 'AbortError'));
    } else if (message.reason === 'other') {
      waiting.reject(new Error(message.detail));
    } else {
      waiting.reject(new AudioReadError(message.reason, message.detail));
    }
  });
  worker.addEventListener('error', (event) => {
    const error = new Error(event.message || 'El worker de audio falló');
    for (const waiting of pending.values()) waiting.reject(error);
    pending.clear();
  });

  const send = (request: AudioRequest, transfer: Transferable[] = []) =>
    worker.postMessage(request, transfer);
  const ask = (build: (id: number) => AudioRequest): Promise<AudioEvent> => {
    const id = nextId++;
    return new Promise<AudioEvent>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      send(build(id));
    });
  };

  try {
    const opened = await ask((id) => ({ type: 'open', id, file }));
    if (opened.type !== 'opened') throw new Error('Respuesta inesperada del worker de audio');
    const { info } = opened;

    return {
      info,
      async readBlock(block, signal) {
        if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
        const id = nextId++;
        const result = new Promise<AudioEvent>((resolve, reject) => {
          pending.set(id, { resolve, reject });
        });
        const onAbort = () => send({ type: 'cancel', id });
        signal?.addEventListener('abort', onAbort, { once: true });
        send({ type: 'readBlock', id, block });
        try {
          const event = await result;
          if (event.type !== 'block') throw new Error('Respuesta inesperada del worker de audio');
          return { pcm: event.pcm, energy: event.energy };
        } finally {
          signal?.removeEventListener('abort', onAbort);
        }
      },
      close() {
        send({ type: 'close' });
        worker.terminate();
      },
    };
  } catch (error) {
    worker.terminate();
    throw error;
  }
}
