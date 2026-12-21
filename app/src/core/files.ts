// Qué tipo de archivo es, según su nombre y tipo MIME. Puro: no lee el archivo.

export type FileKind = 'video' | 'audio' | 'transcript' | 'unknown';
export type TranscriptFormat = 'srt' | 'vtt' | 'txt';

// Formatos que Tijo declara compatibles (los que el producto promete)...
const VIDEO_COMMON = ['mp4', 'mov', 'mkv', 'webm'];
const AUDIO_COMMON = ['mp3', 'wav', 'm4a'];
// ...y otros que el navegador a veces puede leer: se aceptan con un aviso ("formato dudoso").
const VIDEO_OTHER = ['m4v', 'avi', 'mpg', 'mpeg', 'ogv', '3gp', 'wmv', 'flv', 'ts'];
const AUDIO_OTHER = ['aac', 'ogg', 'oga', 'opus', 'flac', 'wma'];
const TRANSCRIPT = ['srt', 'vtt', 'txt'];

/** Valor para `<input accept>`: formatos comunes de video, audio y transcripción. */
export const ACCEPT_MEDIA = [...VIDEO_COMMON, ...AUDIO_COMMON].map((e) => `.${e}`).join(',');
export const ACCEPT_TRANSCRIPT = TRANSCRIPT.map((e) => `.${e}`).join(',');
export const ACCEPT_ANY = `${ACCEPT_MEDIA},${ACCEPT_TRANSCRIPT}`;

/** "Video.Final.MP4" -> "mp4". Sin extensión -> "". */
export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 && dot < fileName.length - 1 ? fileName.slice(dot + 1).toLowerCase() : '';
}

export function classifyFile(fileName: string, mime = ''): FileKind {
  const ext = extensionOf(fileName);
  if (VIDEO_COMMON.includes(ext) || VIDEO_OTHER.includes(ext)) return 'video';
  if (AUDIO_COMMON.includes(ext) || AUDIO_OTHER.includes(ext)) return 'audio';
  if (TRANSCRIPT.includes(ext)) return 'transcript';
  // Sin extensión conocida, se mira el tipo MIME (por ejemplo, archivos arrastrados desde otras apps).
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'text/vtt' || mime === 'application/x-subrip') return 'transcript';
  return 'unknown';
}

/** ¿Es uno de los formatos que Tijo declara compatibles? (no es lo mismo que "el navegador puede leerlo") */
export function isCommonFormat(fileName: string): boolean {
  const ext = extensionOf(fileName);
  return [...VIDEO_COMMON, ...AUDIO_COMMON, ...TRANSCRIPT].includes(ext);
}

/** Adivina el formato de un texto de transcripción por su contenido. */
export function detectTranscriptFormat(text: string): TranscriptFormat {
  const head = text.replace(/^\uFEFF/, '').trimStart();
  if (/^WEBVTT/i.test(head)) return 'vtt';
  if (/\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->\s*\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}/.test(head))
    return 'srt';
  return 'txt';
}
