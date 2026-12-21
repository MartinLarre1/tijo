// Validación estructural del XML de Final Cut 7 (XMEML) que exporta Tijo. `npm run validate:xml [archivos.xml]`.
// Sin argumentos revisa los archivos esperados de `tests/fixtures/export/`. Node 24 ejecuta este .ts directamente.
//
// Revisa: XML bien formado; raíz <xmeml> con <sequence>; <rate> con timebase entero y ntsc TRUE/FALSE; en cada
// <clipitem>, start/end/in/out enteros, `end - start == out - in` (> 0); sin solapes dentro de una pista; cada
// <linkclipref> apunta a un clipitem que existe; cada <file id> se define entero una vez (con <pathurl> o <name>);
// la duración de la secuencia es el final del último clip.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

type Node = Record<string, unknown>;

const ARRAYS = new Set(['sequence', 'track', 'clipitem', 'link']);
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseTagValue: false,
  isArray: (name) => ARRAYS.has(name),
});

const asNode = (value: unknown): Node | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Node) : undefined;
const list = (value: unknown): Node[] =>
  Array.isArray(value)
    ? value.flatMap((v: unknown): Node[] => {
        const node = asNode(v);
        return node ? [node] : [];
      })
    : asNode(value)
      ? [value as Node]
      : [];
const text = (value: unknown): string | undefined =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : undefined;

/** Devuelve la lista de problemas (vacía si el XML pasa). */
export function validateXmeml(xml: string): string[] {
  const wellFormed = XMLValidator.validate(xml);
  if (wellFormed !== true)
    return [`XML mal formado: ${wellFormed.err.msg} (línea ${wellFormed.err.line})`];

  const problems: string[] = [];
  const xmeml = asNode(asNode(parser.parse(xml) as unknown)?.xmeml);
  if (!xmeml) return ['falta la raíz <xmeml>'];
  const sequences = list(xmeml.sequence);
  if (sequences.length === 0) problems.push('falta <sequence>');

  const checkRate = (rate: unknown, where: string) => {
    const node = asNode(rate);
    if (!node) {
      problems.push(`${where}: falta <rate>`);
      return;
    }
    if (!/^\d+$/.test(text(node.timebase) ?? ''))
      problems.push(`${where}: <timebase> no es entero`);
    if (!/^(TRUE|FALSE)$/.test(text(node.ntsc) ?? ''))
      problems.push(`${where}: <ntsc> no es TRUE/FALSE`);
  };

  const fileDefinitions = new Map<string, number>();
  const fileReferences = new Set<string>();

  sequences.forEach((sequence, s) => {
    const where = `secuencia ${s + 1}`;
    checkRate(sequence.rate, where);
    const media = asNode(sequence.media);
    if (!media) {
      problems.push(`${where}: falta <media>`);
      return;
    }

    const clipIds = new Set<string>();
    const links: string[] = [];
    let last = 0;
    for (const kind of ['video', 'audio'] as const) {
      list(asNode(media[kind])?.track).forEach((track, t) => {
        let previousEnd = -Infinity;
        list(track.clipitem).forEach((clip, c) => {
          const at = `${where}, ${kind} pista ${t + 1}, clip ${c + 1}`;
          const id = text(clip['@id']);
          if (!id) problems.push(`${at}: clipitem sin id`);
          else if (clipIds.has(id)) problems.push(`${at}: id repetido ${id}`);
          else clipIds.add(id);
          checkRate(clip.rate, at);

          const values: Record<string, number> = {};
          for (const key of ['start', 'end', 'in', 'out']) {
            const raw = text(clip[key]) ?? '';
            if (!/^-?\d+$/.test(raw))
              problems.push(`${at}: <${key}> no es un cuadro entero (${raw})`);
            values[key] = Number(raw);
          }
          const { start = 0, end = 0, in: inPoint = 0, out = 0 } = values;
          if (end - start !== out - inPoint)
            problems.push(
              `${at}: end - start (${end - start}) distinto de out - in (${out - inPoint})`,
            );
          if (end <= start) problems.push(`${at}: el clip no dura nada`);
          if (start < previousEnd) problems.push(`${at}: se solapa con el clip anterior`);
          previousEnd = end;
          last = Math.max(last, end);

          const file = asNode(clip.file);
          const fileId = text(file?.['@id']);
          if (!file || !fileId) problems.push(`${at}: falta <file id>`);
          else if (text(file.pathurl) !== undefined || text(file.name) !== undefined) {
            fileDefinitions.set(fileId, (fileDefinitions.get(fileId) ?? 0) + 1);
            checkRate(file.rate, `${at}, file`);
            if (!/^\d+$/.test(text(file.duration) ?? ''))
              problems.push(`${at}: <file><duration> no es entero`);
          } else fileReferences.add(fileId);

          for (const link of list(clip.link)) {
            const ref = text(link.linkclipref);
            if (ref) links.push(ref);
          }
        });
      });
    }
    for (const ref of links)
      if (!clipIds.has(ref))
        problems.push(`${where}: <linkclipref> apunta a "${ref}", que no existe`);
    const duration = text(sequence.duration);
    if (duration !== undefined && Number(duration) !== last)
      problems.push(
        `${where}: <duration> ${duration} distinto del final del último clip (${last})`,
      );
  });

  for (const [id, count] of fileDefinitions)
    if (count > 1) problems.push(`<file id="${id}"> está definido ${count} veces`);
  for (const id of fileReferences)
    if (!fileDefinitions.has(id)) problems.push(`<file id="${id}"> se nombra pero no se define`);
  return problems;
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const fixtures = fileURLToPath(new URL('../tests/fixtures/export/', import.meta.url));
  const paths =
    process.argv.length > 2
      ? process.argv.slice(2)
      : readdirSync(fixtures)
          .filter((name) => name.endsWith('.xml'))
          .map((name) => join(fixtures, name));
  let failed = 0;
  for (const path of paths) {
    const problems = validateXmeml(readFileSync(path, 'utf8'));
    if (problems.length === 0) console.log(`OK    ${path}`);
    else {
      failed += 1;
      console.error(`FALLA ${path}`);
      for (const problem of problems) console.error(`  - ${problem}`);
    }
  }
  if (paths.length === 0) {
    console.error('No hay archivos XML para validar.');
    process.exitCode = 1;
  } else if (failed > 0) process.exitCode = 1;
}
