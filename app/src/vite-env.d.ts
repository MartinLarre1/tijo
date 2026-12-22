/// <reference types="vite/client" />

/** Archivo que el build parte en trozos (vite-plugins/split-files.ts); se abre con `loadLargeFile`. */
declare module '*?chunks' {
  import type { LargeFile } from '@/storage/large-file';
  const file: LargeFile;
  export default file;
}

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
