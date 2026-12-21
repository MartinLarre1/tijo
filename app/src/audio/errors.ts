// Por qué puede fallar la lectura del audio de un archivo. Va aparte de `extract.ts` para que quien solo necesita
// reconocer el error (el orquestador de `storage/`) no arrastre mediabunny al paquete de la página.

export type AudioFailure =
  /** El archivo no tiene pista de audio. */
  | 'noAudio'
  /** Tiene audio, pero este navegador no sabe decodificar ese códec. */
  | 'cannotDecode'
  /** No se pudo leer como video o audio. */
  | 'unreadable';

export class AudioReadError extends Error {
  constructor(
    readonly reason: AudioFailure,
    readonly detail?: string,
  ) {
    super(detail ? `${reason}: ${detail}` : reason);
    this.name = 'AudioReadError';
  }
}
