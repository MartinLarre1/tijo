// Lee duración, resolución y una miniatura de un video o audio, sin subirlo a ningún lado: usa un
// <video>/<audio> del propio navegador sobre una URL local (blob:) del archivo.
// Los fotogramas por segundo (fps) no se pueden leer así: se miden después, al procesar el video (mediabunny, en
// `audio/extract.ts`), y se guardan en el proyecto (`storage/processing.ts`).

export type MediaMetadata = {
  duration: number;
  width?: number;
  height?: number;
  /** Imagen JPEG como data URL, si se pudo sacar (mejor esfuerzo). */
  thumbnail?: string;
};

export class MediaReadError extends Error {
  constructor(readonly reason: 'unsupported' | 'timeout') {
    super(reason);
    this.name = 'MediaReadError';
  }
}

const TIMEOUT_MS = 20_000;
const THUMB_WIDTH = 320;

function waitFor(element: HTMLMediaElement, eventName: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(() => reject(new MediaReadError('timeout'))), TIMEOUT_MS);
    const onOk = () => finish(resolve);
    const onError = () => finish(() => reject(new MediaReadError('unsupported')));
    function finish(done: () => void) {
      clearTimeout(timer);
      element.removeEventListener(eventName, onOk);
      element.removeEventListener('error', onError);
      done();
    }
    element.addEventListener(eventName, onOk, { once: true });
    element.addEventListener('error', onError, { once: true });
  });
}

function captureThumbnail(video: HTMLVideoElement): string | undefined {
  if (!video.videoWidth || !video.videoHeight) return undefined;
  const width = Math.min(THUMB_WIDTH, video.videoWidth);
  const height = Math.round((video.videoHeight / video.videoWidth) * width);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  context.drawImage(video, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.7);
}

export async function readMediaMetadata(
  file: File,
  kind: 'video' | 'audio',
): Promise<MediaMetadata> {
  const url = URL.createObjectURL(file);
  const element = document.createElement(kind);
  element.preload = 'metadata';
  element.muted = true;
  try {
    element.src = url;
    await waitFor(element, 'loadedmetadata');
    const duration = element.duration;
    // Algunos archivos (por ejemplo, WEBM grabados en vivo) no declaran duración: no se puede usar.
    if (!Number.isFinite(duration)) throw new MediaReadError('unsupported');
    if (!(element instanceof HTMLVideoElement)) return { duration };

    const metadata: MediaMetadata = {
      duration,
      width: element.videoWidth || undefined,
      height: element.videoHeight || undefined,
    };
    try {
      element.currentTime = Math.min(1, duration / 10);
      await waitFor(element, 'seeked');
      metadata.thumbnail = captureThumbnail(element);
    } catch {
      // La miniatura es un extra: sin ella el proyecto se crea igual.
    }
    return metadata;
  } finally {
    element.removeAttribute('src');
    element.load();
    URL.revokeObjectURL(url);
  }
}
