// Qué navegador es y si alcanza para Tijo. Lógica pura: recibe datos, no toca el DOM.

export type BrowserEngine = 'chromium' | 'gecko' | 'webkit' | 'unknown';

export type BrowserInfo = {
  /** Nombre para mostrar ("Chrome", "Firefox"...). Brave se identifica como Chrome. */
  name: string | null;
  /** Versión principal, o null si no se pudo leer. */
  version: number | null;
  engine: BrowserEngine;
};

/** `full` = todo disponible; `limited` = funciona con restricciones; `unsupported` = falta algo esencial. */
export type SupportTier = 'full' | 'limited' | 'unsupported';

export type EssentialFeatures = {
  webAssembly: boolean;
  workers: boolean;
  indexedDB: boolean;
};

export type SupportAssessment = {
  tier: SupportTier;
  /** Nombres de las funciones esenciales que faltan (vacío si no falta ninguna). */
  missing: (keyof EssentialFeatures)[];
};

/** Chromium desde esta versión trae WebGPU, File System Access y WebCodecs estables. */
export const MIN_FULL_CHROMIUM_VERSION = 113;

function major(match: RegExpExecArray | null): number | null {
  const value = match?.[1];
  return value ? Number.parseInt(value, 10) : null;
}

/** Lee el user agent. Es una heurística: sirve para avisar, no para bloquear. */
export function parseUserAgent(ua: string): BrowserInfo {
  // Firefox en iOS (FxiOS) y Chrome en iOS (CriOS) usan WebKit por debajo.
  const fxios = /FxiOS\/(\d+)/.exec(ua);
  if (fxios) return { name: 'Firefox', version: major(fxios), engine: 'webkit' };
  const crios = /CriOS\/(\d+)/.exec(ua);
  if (crios) return { name: 'Chrome', version: major(crios), engine: 'webkit' };

  const edge = /Edg(?:e|A|iOS)?\/(\d+)/.exec(ua);
  if (edge) return { name: 'Edge', version: major(edge), engine: 'chromium' };
  const opera = /OPR\/(\d+)/.exec(ua);
  if (opera) return { name: 'Opera', version: major(opera), engine: 'chromium' };
  const firefox = /Firefox\/(\d+)/.exec(ua);
  if (firefox) return { name: 'Firefox', version: major(firefox), engine: 'gecko' };
  const chrome = /Chrome\/(\d+)/.exec(ua);
  if (chrome) return { name: 'Chrome', version: major(chrome), engine: 'chromium' };
  const safari = /Version\/(\d+)[\d.]*.*Safari\//.exec(ua);
  if (safari) return { name: 'Safari', version: major(safari), engine: 'webkit' };

  // null (no un texto en español): cada pantalla pone su propia traducción de "navegador desconocido".
  return { name: null, version: null, engine: 'unknown' };
}

export function assessSupport(
  browser: BrowserInfo,
  features: EssentialFeatures,
): SupportAssessment {
  const missing = (Object.keys(features) as (keyof EssentialFeatures)[]).filter(
    (key) => !features[key],
  );
  if (missing.length > 0) return { tier: 'unsupported', missing };

  const modernChromium =
    browser.engine === 'chromium' &&
    browser.version !== null &&
    browser.version >= MIN_FULL_CHROMIUM_VERSION;
  return { tier: modernChromium ? 'full' : 'limited', missing: [] };
}
