/// <reference types="vite/client" />

/** Versión de package.json, inyectada por Vite (ver `define` en vite.config.ts). */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  readonly VITE_SITE_URL?: string;
  readonly VITE_YOUTUBE_URL?: string;
  readonly VITE_INSTAGRAM_URL?: string;
  readonly VITE_TIKTOK_URL?: string;
  readonly VITE_X_URL?: string;
  readonly VITE_REPORT_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
