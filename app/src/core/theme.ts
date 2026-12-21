// Lógica pura del tema (sin DOM): qué guardó la persona y qué tema se muestra.

export type ThemePreference = 'dark' | 'light' | 'system';
export type ResolvedTheme = 'dark' | 'light';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['dark', 'light', 'system'];

/** Convierte lo que haya en el almacenamiento en una preferencia válida (o la de respaldo). */
export function parseThemePreference(value: unknown, fallback: ThemePreference): ThemePreference {
  return value === 'dark' || value === 'light' || value === 'system' ? value : fallback;
}

/** 'system' sigue al sistema operativo; 'dark' y 'light' son una elección explícita. */
export function resolveTheme(
  preference: ThemePreference,
  systemPrefersLight: boolean,
): ResolvedTheme {
  if (preference === 'system') return systemPrefersLight ? 'light' : 'dark';
  return preference;
}
