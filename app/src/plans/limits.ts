// Límites de la app. Tijo es gratis, sin cuentas ni cobros: existen para cuidar la memoria del navegador.
// La portada y las preguntas frecuentes dicen estos números (hay una prueba que lo comprueba).

export type Limits = {
  maxProjects: number;
  maxVideoMinutes: number;
  maxIdeasPerProject: number;
  renderClips: boolean;
};

const LIMITS: Limits = {
  maxProjects: 20,
  maxVideoMinutes: 120,
  maxIdeasPerProject: 100,
  renderClips: true,
};

/** Devuelve una copia para que nadie modifique la definición por accidente. */
export function getLimits(): Limits {
  return { ...LIMITS };
}
