// File System Access API: elegir un archivo y quedarse con un "enlace" para reabrirlo después sin volver
// a pedírselo a la persona. Solo existe en navegadores basados en Chromium; sin ella todo sigue
// funcionando con el selector de archivos normal (y hay que volver a elegir el video al reabrir).

type PickerWindow = Window & {
  showOpenFilePicker?: (options?: { multiple?: boolean }) => Promise<FileSystemFileHandle[]>;
};

type ItemWithHandle = DataTransferItem & {
  getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
};

export function canRememberFiles(): boolean {
  return typeof (window as PickerWindow).showOpenFilePicker === 'function';
}

/** Abre el selector del navegador. Devuelve `null` si la persona lo cancela. */
export async function pickFileWithHandle(): Promise<{
  file: File;
  handle: FileSystemFileHandle;
} | null> {
  const picker = (window as PickerWindow).showOpenFilePicker;
  if (!picker) throw new Error('File System Access no disponible');
  try {
    const [handle] = await picker.call(window, { multiple: false });
    if (!handle) return null;
    return { file: await handle.getFile(), handle };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
}

/**
 * Obtiene el enlace de un archivo arrastrado. Hay que llamarla DENTRO del evento de soltar (el navegador
 * invalida el elemento al terminar): por eso la llamada a `getAsFileSystemHandle` ocurre de inmediato.
 */
export async function handleFromDropItem(
  item: DataTransferItem | undefined,
): Promise<FileSystemFileHandle | undefined> {
  // `getAsFileSystemHandle` solo existe en Chromium (y TypeScript no lo trae): el método es opcional.
  const withHandle: ItemWithHandle | undefined = item;
  if (typeof withHandle?.getAsFileSystemHandle !== 'function') return undefined;
  try {
    const handle = await withHandle.getAsFileSystemHandle();
    return handle?.kind === 'file' ? (handle as FileSystemFileHandle) : undefined;
  } catch {
    return undefined;
  }
}
