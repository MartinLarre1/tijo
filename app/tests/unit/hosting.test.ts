import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HOSTING_LIMITS, hostingProblems } from '../../vite-plugins/hosting-limits';
import { PART_BYTES, splitBytes } from '../../vite-plugins/split-files';

describe('límites del alojamiento', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'tijo-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), 'x');
    writeFileSync(join(dir, 'assets/a.wasm'), new Uint8Array(100));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('nada que decir si todo cabe (el máximo justo también)', () => {
    expect(hostingProblems(dir)).toEqual([]);
    expect(hostingProblems(dir, { fileBytes: 100, files: 2 })).toEqual([]);
  });
  it('señala el archivo que se pasa, también en subcarpetas', () => {
    const problems = hostingProblems(dir, { fileBytes: 99, files: 2 });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('a.wasm pesa 100 bytes');
  });
  it('señala si hay demasiados archivos (las carpetas no cuentan)', () => {
    expect(hostingProblems(dir, { fileBytes: 100, files: 1 })).toEqual([
      'hay 2 archivos y el máximo es 1',
    ]);
  });
});

describe('splitBytes', () => {
  it('un trozo cabe de sobra en el alojamiento', () => {
    expect(PART_BYTES).toBeLessThan(HOSTING_LIMITS.fileBytes);
  });
  it('parte en orden, conserva la extensión y pone el hash del contenido en el nombre', () => {
    const data = Uint8Array.from({ length: 25 }, (_, i) => i);
    const parts = splitBytes('motor.simd.wasm', data, 10);
    expect(parts.map((part) => part.bytes.length)).toEqual([10, 10, 5]);
    expect(Buffer.concat(parts.map((part) => part.bytes))).toEqual(Buffer.from(data));
    for (const [i, part] of parts.entries())
      expect(part.fileName).toBe(`motor.simd.${i + 1}-3.${part.sha256.slice(0, 10)}.wasm`);
  });
  it('si el tamaño es múltiplo exacto no sobra un trozo vacío; uno chico queda en uno', () => {
    expect(splitBytes('a.wasm', new Uint8Array(20), 10)).toHaveLength(2);
    expect(splitBytes('a.wasm', new Uint8Array(3), 10)).toHaveLength(1);
  });
});
