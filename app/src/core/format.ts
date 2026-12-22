// Formatos de números y textos para mostrar. Puro: sin DOM ni idioma (las unidades son universales).

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** 1536 -> "1.5 KB", 10240 -> "10 KB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const text = value >= 10 || unit === 0 ? Math.round(value).toString() : value.toFixed(1);
  return `${text} ${UNITS[unit] ?? 'B'}`;
}

/** Dólares en el formato del idioma: 0.05 -> "0,05 US$" o "$0.05". */
export const formatUsd = (amount: number, locale: string): string =>
  new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' }).format(amount);

/** 4324 -> "1 h 12 min", 90 -> "1 min", 45 -> "45 s". Redondea al segundo. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  if (m > 0) return s > 0 && m < 10 ? `${m} min ${s} s` : `${m} min`;
  return `${s} s`;
}

/** 725.9 -> "00:12:05" (se trunca, no se redondea: así un tiempo nunca "se adelanta"). */
export function formatTimecode(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** 725.34 -> "00:12:05.340". Para el modo de tiempo exacto del editor. */
export function formatPreciseTime(seconds: number): string {
  const ms = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds * 1000 : 0));
  return `${formatTimecode(Math.floor(ms / 1000))}.${(ms % 1000).toString().padStart(3, '0')}`;
}

/** "1:05.5", "00:01:05,500" o "65.5" -> 65.5. Devuelve null si no se entiende. */
export function parsePreciseTime(text: string): number | null {
  const match = /^(?:(?:(\d{1,2}):)?(\d{1,2}):)?(\d{1,5}(?:[.,]\d{1,3})?)$/.exec(text.trim());
  if (!match) return null;
  const seconds = Number((match[3] ?? '').replace(',', '.'));
  if (match[2] !== undefined && seconds >= 60) return null;
  if (match[1] !== undefined && Number(match[2]) >= 60) return null;
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + seconds;
}

/** "Mi Video: ¡Parte 1!" ->"mi-video-parte-1". Para nombres de archivo. */
export function slugify(text: string, fallback = 'proyecto'): string {
  const slug = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return slug || fallback;
}

/** Quita la extensión: "podcast_ep42.mp4" -> "podcast_ep42". */
export function stripExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}
