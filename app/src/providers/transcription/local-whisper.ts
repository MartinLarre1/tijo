import { WHISPER_MODELS, modelForEngine, type WhisperDevice, type WhisperModelId } from './models';
import { RUNTIME_FILE, type LoadedInfo, type WorkerEvent, type WorkerRequest } from './protocol';
import {
  AbortedError,
  type PrepareOptions,
  type RawWord,
  type TranscribeOptions,
  type TranscriptionProvider,
} from './types';

/** Si el worker no contesta a una cancelación en este tiempo, se lo termina a la fuerza. */
const HARD_STOP_MS = 4000;

type Pending = {
  resolve: (event: WorkerEvent) => void;
  reject: (error: Error) => void;
  onEvent?: (event: WorkerEvent) => void;
};

/**
 * Whisper corriendo en TU navegador (transformers.js en un worker). El audio no sale de tu equipo; solo se
 * descarga el modelo, una vez.
 */
export class LocalWhisper implements TranscriptionProvider {
  readonly id: string;
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private info: LoadedInfo | null = null;
  private downloaded = new Map<string, { loaded: number; total: number }>();

  constructor(
    private readonly model: WhisperModelId,
    // CPU por defecto: medido en una GTX 1650 SUPER, con tiempos por palabra la GPU fue 4,9 veces MÁS LENTA
    // que la CPU de 4 hilos (0,41x contra 1,98x tiempo real con `base`), por las atenciones cruzadas que hay que
    // devolver de la GPU en cada paso. 'auto' y 'webgpu' siguen disponibles para probar con otros equipos.
    private readonly device: WhisperDevice | 'auto' = 'wasm',
  ) {
    this.id = `local-whisper-${model}`;
  }

  static forEngine(engine: Parameters<typeof modelForEngine>[0]): LocalWhisper | null {
    const model = modelForEngine(engine);
    return model ? new LocalWhisper(model) : null;
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('../../workers/whisper.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.addEventListener('message', (event: MessageEvent<WorkerEvent>) => {
      const message = event.data;
      const pending = this.pending.get(message.id);
      if (!pending) return;
      pending.onEvent?.(message);
      if (message.type === 'loaded' || message.type === 'result' || message.type === 'language') {
        this.pending.delete(message.id);
        pending.resolve(message);
      } else if (message.type === 'error') {
        this.pending.delete(message.id);
        pending.reject(message.aborted ? new AbortedError() : new Error(message.message));
      }
    });
    worker.addEventListener('error', (event) => {
      // Un fallo fuera de una petición (el script no cargó, se acabó la memoria...): se avisa a quien espera.
      this.failAll(new Error(event.message || 'El worker de transcripción falló'));
    });
    this.worker = worker;
    return worker;
  }

  private failAll(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
    this.info = null;
  }

  private request(
    build: (id: number) => WorkerRequest,
    options: {
      signal?: AbortSignal;
      onEvent?: (event: WorkerEvent) => void;
      transfer?: Transferable[];
    },
  ): Promise<WorkerEvent> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<WorkerEvent>((resolve, reject) => {
      const { signal } = options;
      if (signal?.aborted) {
        reject(new AbortedError());
        return;
      }
      let hardStop: ReturnType<typeof setTimeout> | undefined;
      const onAbort = () => {
        worker.postMessage({ type: 'abort' } satisfies WorkerRequest);
        // Casi siempre el worker contesta en menos de un segundo. Si no, se lo termina (se recargará
        // desde la caché del navegador en la siguiente petición).
        hardStop = setTimeout(() => this.failAll(new AbortedError()), HARD_STOP_MS);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort);
        if (hardStop) clearTimeout(hardStop);
      };
      this.pending.set(id, {
        onEvent: options.onEvent,
        resolve: (event) => {
          cleanup();
          resolve(event);
        },
        reject: (error) => {
          cleanup();
          reject(error);
        },
      });
      worker.postMessage(build(id), options.transfer ?? []);
    });
  }

  async prepare(options: PrepareOptions = {}): Promise<LoadedInfo> {
    this.downloaded = new Map();
    const modelInfo = WHISPER_MODELS[this.model];
    const event = await this.request(
      (id) => ({ type: 'load', id, model: this.model, device: this.device }),
      {
        signal: options.signal,
        onEvent: (message) => {
          if (message.type !== 'download') return;
          this.downloaded.set(message.file, { loaded: message.loaded, total: message.total });
          let loadedBytes = 0;
          let seenTotal = 0;
          for (const file of this.downloaded.values()) {
            loadedBytes += file.loaded;
            seenTotal += file.total;
          }
          // El total real solo se conoce archivo por archivo: se usa el mayor entre lo visto y lo esperado.
          // ONNX Runtime va aparte: solo cuenta si se está bajando (la próxima vez ya está guardado).
          const runtime = this.downloaded.get(RUNTIME_FILE)?.total ?? 0;
          const expected = Math.max(
            seenTotal,
            modelInfo.downloadBytes[this.info?.device ?? 'wasm'] + runtime,
          );
          options.onDownload?.({
            loadedBytes,
            totalBytes: expected,
            fraction: Math.min(1, loadedBytes / expected),
          });
        },
      },
    );
    if (event.type !== 'loaded') throw new Error('Respuesta inesperada del worker');
    const { type: _type, id: _id, ...info } = event;
    this.info = info;
    return info;
  }

  async transcribe(audio: Float32Array, options: TranscribeOptions): Promise<RawWord[]> {
    // Se copia el audio: el original es de quien llama y al transferirlo al worker quedaría vacío.
    const copy = audio.slice();
    const event = await this.request(
      (id) => ({ type: 'transcribe', id, audio: copy, language: options.language }),
      {
        signal: options.signal,
        transfer: [copy.buffer],
        onEvent: (message) => {
          if (message.type === 'progress') {
            options.onProgress?.(message.done / message.total);
          } else if (message.type === 'loaded') {
            // La GPU falló a mitad y el worker pasó a la CPU: se recuerda para el informe.
            const { type: _type, id: _id, ...info } = message;
            this.info = info;
          }
        },
      },
    );
    if (event.type !== 'result') throw new Error('Respuesta inesperada del worker');
    return event.words;
  }

  async detectLanguage(
    audio: Float32Array,
    options: { signal?: AbortSignal } = {},
  ): Promise<string | null> {
    const copy = audio.slice();
    const event = await this.request((id) => ({ type: 'detectLanguage', id, audio: copy }), {
      signal: options.signal,
      transfer: [copy.buffer],
    });
    if (event.type !== 'language') throw new Error('Respuesta inesperada del worker');
    return event.language;
  }

  /** Cómo quedó cargado el modelo (dispositivo, hilos...), o null si aún no se cargó. */
  get loadedInfo(): LoadedInfo | null {
    return this.info;
  }

  dispose(): void {
    this.failAll(new AbortedError('Liberado'));
  }
}
