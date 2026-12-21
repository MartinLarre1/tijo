/** Identificador único para proyectos e ideas. `crypto.randomUUID` existe en navegadores (contexto seguro) y en Node. */
export function newId(): string {
  return globalThis.crypto.randomUUID();
}
