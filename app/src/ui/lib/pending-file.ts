// El video que se acaba de elegir en "Nuevo proyecto" pasa a la pantalla de procesamiento por aquí, en memoria.
// No se guarda en ningún lado (un `File` no se puede guardar en el historial del navegador): si la página se
// recarga, la pantalla de procesamiento lo vuelve a pedir (archivo enlazado o elegirlo otra vez).

const pending = new Map<string, File>();

export function stashFile(projectId: string, file: File): void {
  pending.set(projectId, file);
}

export function peekFile(projectId: string): File | undefined {
  return pending.get(projectId);
}

export function forgetFile(projectId: string): void {
  pending.delete(projectId);
}
