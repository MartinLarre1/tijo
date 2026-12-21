// Texto con enlaces mínimos para los archivos de i18n: "Mira [los planes](/planes) o [Groq](https://...)".
// No es Markdown completo a propósito: solo enlaces, para que los textos traducidos no lleven HTML.

export type RichPart =
  { type: 'text'; text: string } | { type: 'link'; text: string; href: string };

const LINK_PATTERN = /\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Interno (`/ruta`) o externo seguro (`https://`). Cualquier otra cosa se descarta. */
export function isSafeHref(href: string): boolean {
  if (href.startsWith('/') && !href.startsWith('//')) return true;
  try {
    return new URL(href).protocol === 'https:';
  } catch {
    return false;
  }
}

export function parseRichText(input: string): RichPart[] {
  const parts: RichPart[] = [];
  let last = 0;
  for (const match of input.matchAll(LINK_PATTERN)) {
    const [whole, label = '', href = ''] = match;
    const start = match.index;
    if (start > last) parts.push({ type: 'text', text: input.slice(last, start) });
    // Un enlace inseguro se muestra como texto plano (nunca como <a href="javascript:...">).
    parts.push(
      isSafeHref(href) ? { type: 'link', text: label, href } : { type: 'text', text: label },
    );
    last = start + whole.length;
  }
  if (last < input.length) parts.push({ type: 'text', text: input.slice(last) });
  return parts;
}
