// Reabrir el video de un proyecto a partir del archivo enlazado (File System Access API).
// Esa API solo existe en navegadores basados en Chromium; sin ella hay que volver a elegir el archivo.
// Los tipos son mínimos a propósito: no dependemos de paquetes de tipos para una API que no es universal.

export type FileHandleLike = {
  name: string;
  getFile(): Promise<File>;
  queryPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>;
};

export type ResolvedFile =
  /** El archivo se pudo leer. */
  | { status: 'ok'; file: File }
  /** La persona no dio permiso para volver a leerlo. */
  | { status: 'denied' }
  /** Solo en modo no interactivo: el navegador necesita preguntar, y eso requiere un clic de la persona. */
  | { status: 'needsPermission' }
  /** El archivo ya no está donde estaba (movido, renombrado o borrado). */
  | { status: 'missing' }
  /** No hay archivo enlazado o el navegador no lo soporta: hay que volver a elegirlo. */
  | { status: 'unsupported' };

export type ResolveOptions = {
  /**
   * `true` (por defecto): si el permiso está pendiente, lo pide. Eso necesita un gesto de la persona (un
   * clic), así que solo se debe llamar así desde un manejador de clic.
   * `false`: nunca pregunta; sirve para intentar reabrir el video al cargar la página sin molestar.
   */
  interactive?: boolean;
};

export async function resolveHandle(
  handle: FileHandleLike | undefined,
  { interactive = true }: ResolveOptions = {},
): Promise<ResolvedFile> {
  if (!handle || typeof handle.getFile !== 'function') return { status: 'unsupported' };

  if (handle.queryPermission) {
    let permission: PermissionState;
    try {
      permission = await handle.queryPermission({ mode: 'read' });
      if (permission === 'prompt') {
        if (!interactive) return { status: 'needsPermission' };
        if (handle.requestPermission) permission = await handle.requestPermission({ mode: 'read' });
      }
    } catch {
      // Un permiso que lanza un error (handle de otra sesión, API incompleta): se trata como archivo no disponible.
      return { status: 'unsupported' };
    }
    if (permission !== 'granted') return { status: 'denied' };
  }

  try {
    return { status: 'ok', file: await handle.getFile() };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotAllowedError')
      return { status: 'denied' };
    return { status: 'missing' };
  }
}
