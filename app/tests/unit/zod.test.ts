import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from '../../src/core/zod';

const src = new URL('../../src/', import.meta.url);

describe('zod sin `new Function` (lo bloquea la CSP)', () => {
  it('está configurado sin compilación', () => {
    expect(z.config().jitless).toBe(true);
  });

  it('ningún otro archivo importa zod directo', () => {
    const direct = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) =>
        /from 'zod'/.test(readFileSync(new URL(file.replaceAll('\\', '/'), src), 'utf8')),
      );
    expect(direct.map((file) => file.replaceAll('\\', '/'))).toEqual(['core/zod.ts']);
  });
});
