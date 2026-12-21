import { describe, expect, it } from 'vitest';
import { isSafeHref, parseRichText } from '../../src/core/rich-text';

describe('parseRichText', () => {
  it('texto sin enlaces queda igual', () => {
    expect(parseRichText('Hola mundo')).toEqual([{ type: 'text', text: 'Hola mundo' }]);
    expect(parseRichText('')).toEqual([]);
  });

  it('separa texto y enlaces, internos y externos', () => {
    expect(
      parseRichText('Mira [Planes](/planes) y [Groq](https://console.groq.com/keys). Fin.'),
    ).toEqual([
      { type: 'text', text: 'Mira ' },
      { type: 'link', text: 'Planes', href: '/planes' },
      { type: 'text', text: ' y ' },
      { type: 'link', text: 'Groq', href: 'https://console.groq.com/keys' },
      { type: 'text', text: '. Fin.' },
    ]);
  });

  it('un enlace inseguro se muestra como texto plano, nunca como enlace', () => {
    // Con paréntesis anidados puede quedar un ")" suelto como texto; lo que importa es que no hay enlace.
    const nested = parseRichText('[clic](javascript:alert(1))');
    expect(nested.some((part) => part.type === 'link')).toBe(false);
    expect(nested[0]).toEqual({ type: 'text', text: 'clic' });
    expect(parseRichText('[clic](javascript:alert)')).toEqual([{ type: 'text', text: 'clic' }]);
    expect(parseRichText('[x](http://inseguro.test)')).toEqual([{ type: 'text', text: 'x' }]);
    expect(parseRichText('[x](//evil.test)')).toEqual([{ type: 'text', text: 'x' }]);
    expect(parseRichText('[x](data:text/html;base64,AAAA)')).toEqual([{ type: 'text', text: 'x' }]);
  });
});

describe('isSafeHref', () => {
  it('acepta rutas internas y https; rechaza el resto', () => {
    expect(isSafeHref('/ayuda')).toBe(true);
    expect(isSafeHref('https://aistudio.google.com/apikey')).toBe(true);
    expect(isSafeHref('http://example.com')).toBe(false);
    expect(isSafeHref('//example.com')).toBe(false);
    expect(isSafeHref('javascript:alert(1)')).toBe(false);
    expect(isSafeHref('ayuda')).toBe(false);
  });
});
