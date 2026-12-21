// Detecta qué permite este navegador. Es lo que muestra la página de diagnóstico y lo que usa el aviso
// de navegador no compatible. Nada de esto sale del equipo.

import {
  assessSupport,
  parseUserAgent,
  type BrowserInfo,
  type EssentialFeatures,
  type SupportAssessment,
} from '@/core/browser-support';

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
  const [webGpu, storage] = await Promise.all([detectWebGpu(nav), detectStorage()]);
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

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit] ?? 'B'}`;
}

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
