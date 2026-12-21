// Un worker de Whisper FALSO para las pruebas e2e normales. Habla el mismo protocolo que el real
// (src/providers/transcription/protocol.ts) pero no descarga ningún modelo ni usa la red: devuelve una
// palabra por segundo con texto en español. Así las pruebas ejercitan de verdad el resto del camino (lectura de
// audio con WebCodecs, bloques, guardado, reanudación, ideas, pantallas) sin depender de una descarga de ~80 MB.
//
// Se inyecta interceptando la petición del script del worker (`/assets/whisper.worker-*.js`): el código de la
// aplicación no tiene ningún "modo de prueba". La prueba con el modelo real es `whisper.spec.ts` (opcional).

import type { BrowserContext } from '@playwright/test';

export type FakeWhisperOptions = {
  /** Pausa por cada ventana de 30 s que "transcribe": sirve para tener tiempo de pausar o cancelar. */
  windowDelayMs?: number;
  /** Pausa por cada paso de la "descarga" del modelo (son 5 pasos). */
  downloadStepMs?: number;
};

export function fakeWhisperSource({
  windowDelayMs = 20,
  downloadStepMs = 20,
}: FakeWhisperOptions): string {
  return `
const SPANISH = ['la', 'casa', 'es', 'muy', 'grande', 'y', 'el', 'perro', 'come', 'mucho'];
let aborted = false;
let queue = Promise.resolve();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

self.addEventListener('message', (event) => {
  const request = event.data;
  if (request.type === 'abort') {
    aborted = true;
    return;
  }
  queue = queue.then(() => handle(request));
});

async function handle(request) {
  try {
    if (request.type === 'load') {
      for (let step = 1; step <= 5; step += 1) {
        await sleep(${downloadStepMs});
        self.postMessage({ type: 'download', id: request.id, file: 'onnx/modelo.onnx', loaded: step * 9000000, total: 45000000 });
      }
      self.postMessage({ type: 'loaded', id: request.id, device: 'wasm', threads: 4, isolated: true, loadMs: 200 });
      return;
    }
    if (request.type === 'detectLanguage') {
      await sleep(30);
      self.postMessage({ type: 'language', id: request.id, language: 'es' });
      return;
    }
    aborted = false;
    const seconds = request.audio.length / 16000;
    // Mismas ventanas que el worker real: 30 s con saltos de 20 s.
    const windows = Math.max(1, Math.ceil(Math.max(0, seconds - 10) / 20));
    for (let index = 0; index < windows; index += 1) {
      await sleep(${windowDelayMs});
      if (aborted) {
        const error = new Error('Cancelado');
        error.name = 'AbortError';
        throw error;
      }
      self.postMessage({ type: 'progress', id: request.id, done: index + 1, total: windows });
    }
    const words = [];
    for (let s = 0; s < Math.floor(seconds); s += 1) {
      const word = SPANISH[s % SPANISH.length];
      words.push({ text: (s + 1) % 10 === 0 ? word + '.' : word, start: s, end: s + 0.5 });
    }
    self.postMessage({ type: 'result', id: request.id, words, ms: 1 });
  } catch (error) {
    self.postMessage({ type: 'error', id: request.id, message: String(error && error.message), aborted: aborted || (error && error.name === 'AbortError') });
  }
}
`;
}

/** Sustituye el worker de Whisper por el falso en todo el contexto del navegador. */
export async function useFakeWhisper(context: BrowserContext, options: FakeWhisperOptions = {}) {
  const body = fakeWhisperSource(options);
  await context.route('**/assets/whisper.worker-*.js', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/javascript',
      headers: { 'cross-origin-embedder-policy': 'require-corp' },
      body,
    }),
  );
}
