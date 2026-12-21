import { describe, expect, it } from 'vitest';
import { parseThemePreference, resolveTheme } from '../../src/core/theme';

describe('tema', () => {
  it('parseThemePreference acepta solo valores válidos y usa el respaldo en cualquier otro caso', () => {
    expect(parseThemePreference('light', 'dark')).toBe('light');
    expect(parseThemePreference('system', 'dark')).toBe('system');
    expect(parseThemePreference('dark', 'light')).toBe('dark');
    expect(parseThemePreference('azul', 'dark')).toBe('dark');
    expect(parseThemePreference(null, 'dark')).toBe('dark');
    expect(parseThemePreference(undefined, 'light')).toBe('light');
  });

  it('una elección explícita ignora al sistema operativo', () => {
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme('light', false)).toBe('light');
  });

  it("'system' sigue al sistema operativo", () => {
    expect(resolveTheme('system', true)).toBe('light');
    expect(resolveTheme('system', false)).toBe('dark');
  });
});
