// Detecta qué permite este navegador. Es lo que muestra la página de diagnóstico y lo que usa el aviso
// de navegador no compatible. Nada de esto sale del equipo.

import {
  assessSupport,
  parseUserAgent,
  type BrowserInfo,
  type EssentialFeatures,
  type SupportAssessment,
} from '@/core/browser-support';
import { formatBytes } from '@/core/format';
import {
  WHISPER_CACHE_NAME,
  WHISPER_MODELS,
  WHISPER_MODEL_IDS,
  type WhisperModelId,
} from '@/providers/transcription/models';

export type CapabilityReport = {
  browser: BrowserInfo;
  userAgent: string;
  webAssembly: boolean;
  workers: boolean;
  indexedDB: boolean;
  /** null = no se pudo saber (por ejemplo, el adaptador falló al pedirse). */
  webGpu: boolean | null;
  sharedArrayBuffer: boolean;
  crossOriginIsolated: boolean;
  webCodecs: boolean;
  /** ¿Puede decodificar audio AAC (el de casi todos los MP4 y MOV)? null = no se pudo saber. */
  aacDecoding: boolean | null;
  /** Hilos que usará la CPU para transcribir (1 si la página no está aislada entre orígenes). */
  cpuThreads: number;
  /** Qué modelos de Whisper ya están guardados en este navegador. null = no se pudo saber. */
  models: WhisperModelId[] | null;
  opfs: boolean;
  fileAccess: boolean;
  cores: number | null;
  /** Memoria aproximada en GB: el navegador la redondea, así que solo es una estimación. */
  memoryGb: number | null;
  storage: { usage: number; quota: number } | null;
};

type NavigatorExtras = Navigator & {
  gpu?: { requestAdapter: () => Promise<unknown> };
  deviceMemory?: number;
};

async function detectWebGpu(nav: NavigatorExtras): Promise<boolean | null> {
  if (!nav.gpu) return false;
  try {
    return (await nav.gpu.requestAdapter()) !== null;
  } catch {
    return null;
  }
}

type AudioDecoderLike = {
  isConfigSupported(config: {
    codec: string;
    sampleRate: number;
    numberOfChannels: number;
  }): Promise<{ supported?: boolean }>;
};

/** Prueba de verdad si el navegador decodifica AAC (no solo si existe la API). */
async function detectAacDecoding(): Promise<boolean | null> {
  const decoder = (globalThis as { AudioDecoder?: AudioDecoderLike }).AudioDecoder;
  if (!decoder) return false;
  try {
    const result = await decoder.isConfigSupported({
      codec: 'mp4a.40.2',
      sampleRate: 48000,
      numberOfChannels: 2,
    });
    return result.supported === true;
  } catch {
    return null;
  }
}

/** Modelos de Whisper completos (codificador y decodificador) que ya están en la caché del navegador. */
async function detectCachedModels(): Promise<WhisperModelId[] | null> {
  try {
    if (typeof caches === 'undefined' || !(await caches.has(WHISPER_CACHE_NAME))) return [];
    const urls = (await (await caches.open(WHISPER_CACHE_NAME)).keys()).map(
      (request) => request.url,
    );
    return WHISPER_MODEL_IDS.filter((id) => {
      const repo = WHISPER_MODELS[id].repo;
      const mine = urls.filter((url) => url.includes(repo));
      return (
        mine.some((url) => url.includes('encoder_model')) &&
        mine.some((url) => url.includes('decoder_model'))
      );
    });
  } catch {
    return null;
  }
}

/** ONNX Runtime usa hasta 4 hilos, o la mitad de los núcleos si son menos; sin aislamiento, solo uno. */
export function estimateCpuThreads(cores: number | null, isolated: boolean): number {
  if (!isolated) return 1;
  return Math.min(4, Math.max(1, Math.ceil((cores ?? 2) / 2)));
}

async function detectStorage(): Promise<CapabilityReport['storage']> {
  try {
    const estimate = await navigator.storage.estimate();
    if (estimate.quota === undefined) return null;
    return { usage: estimate.usage ?? 0, quota: estimate.quota };
  } catch {
    return null;
  }
}

export async function collectCapabilities(): Promise<CapabilityReport> {
  const nav = navigator as NavigatorExtras;
  const [webGpu, storage, aacDecoding, models] = await Promise.all([
    detectWebGpu(nav),
    detectStorage(),
    detectAacDecoding(),
    detectCachedModels(),
  ]);
  return {
    browser: parseUserAgent(nav.userAgent),
    userAgent: nav.userAgent,
    webAssembly: typeof WebAssembly === 'object',
    workers: typeof Worker === 'function',
    indexedDB: typeof indexedDB === 'object' && indexedDB !== null,
    webGpu,
    sharedArrayBuffer: typeof SharedArrayBuffer === 'function',
    crossOriginIsolated: globalThis.crossOriginIsolated,
    webCodecs: typeof VideoDecoder === 'function',
    aacDecoding,
    cpuThreads: estimateCpuThreads(nav.hardwareConcurrency || null, globalThis.crossOriginIsolated),
    models,
    opfs: typeof nav.storage?.getDirectory === 'function',
    fileAccess: 'showOpenFilePicker' in window,
    cores: nav.hardwareConcurrency || null,
    memoryGb: nav.deviceMemory ?? null,
    storage,
  };
}

export function essentialFeatures(report: CapabilityReport): EssentialFeatures {
  return { webAssembly: report.webAssembly, workers: report.workers, indexedDB: report.indexedDB };
}

export function assessReport(report: CapabilityReport): SupportAssessment {
  return assessSupport(report.browser, essentialFeatures(report));
}

/** Versión síncrona y barata para el aviso de navegador: solo lo esencial y el navegador. */
export function quickAssessment(): { browser: BrowserInfo; assessment: SupportAssessment } {
  const browser = parseUserAgent(navigator.userAgent);
  const assessment = assessSupport(browser, {
    webAssembly: typeof WebAssembly === 'object',
    workers: typeof Worker === 'function',
    indexedDB: typeof indexedDB === 'object' && indexedDB !== null,
  });
  return { browser, assessment };
}

// El formato de tamaños vive en core/format.ts (puro y probado); se reexporta para quien ya lo importaba de aquí.
export { formatBytes };

/** Texto plano para pegar en un reporte. No incluye video, transcripción ni datos personales. */
export function formatReport(report: CapabilityReport): string {
  const yn = (value: boolean | null) => (value === null ? 'desconocido' : value ? 'sí' : 'no');
  return [
    `Tijo ${__APP_VERSION__}`,
    `Navegador: ${report.browser.name ?? 'desconocido'} ${report.browser.version ?? '?'} (${report.browser.engine})`,
    `User agent: ${report.userAgent}`,
    `WebGPU: ${yn(report.webGpu)}`,
    `SharedArrayBuffer: ${yn(report.sharedArrayBuffer)}`,
    `Aislamiento entre orígenes: ${yn(report.crossOriginIsolated)}`,
    `WebAssembly: ${yn(report.webAssembly)}`,
    `Web Workers: ${yn(report.workers)}`,
    `WebCodecs: ${yn(report.webCodecs)}`,
    `Decodificación de audio AAC: ${yn(report.aacDecoding)}`,
    `Hilos de CPU para transcribir: ${report.cpuThreads}`,
    `Modelos de Whisper guardados: ${report.models === null ? 'desconocido' : report.models.length > 0 ? report.models.join(', ') : 'ninguno'}`,
    `IndexedDB: ${yn(report.indexedDB)}`,
    `OPFS: ${yn(report.opfs)}`,
    `File System Access: ${yn(report.fileAccess)}`,
    `Núcleos: ${report.cores ?? 'desconocido'}`,
    `Memoria (aprox.): ${report.memoryGb ? `${report.memoryGb} GB` : 'desconocida'}`,
    `Almacenamiento: ${
      report.storage
        ? `${formatBytes(report.storage.usage)} usados de ${formatBytes(report.storage.quota)}`
        : 'desconocido'
    }`,
  ].join('\n');
}
