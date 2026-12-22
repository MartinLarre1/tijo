// Parte en trozos los archivos que no caben en el alojamiento (Cloudflare admite 25 MiB por archivo).
//
//   import runtime from 'paquete/archivo.wasm?chunks';   // -> LargeFile: el manifiesto, no el archivo
//   const bytes = await loadLargeFile(runtime);          // src/storage/large-file.ts lo descarga y lo une
//
// El manifiesto (orden, tamaños y SHA-256) queda dentro del JavaScript que lo usa: así nunca se mezcla el de una
// versión del sitio con los trozos de otra. El archivo entero no se copia a `dist/`.
//
// Los trozos conservan la extensión: Cloudflare comprime `application/wasm`, pero no `application/octet-stream`
// (con ONNX Runtime la diferencia es de 27 MB a unos 7 MB descargados).

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { normalizePath, type Plugin, type ResolvedConfig } from 'vite';
import type { LargeFile } from '../src/storage/large-file.ts';

export const PART_BYTES = 20 * 1024 * 1024;

const QUERY = '?chunks';
const PREFIX = '\0chunks:';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export type SplitPart = { fileName: string; bytes: Uint8Array; sha256: string };

/** Trozos en orden, cada uno con el hash de su contenido en el nombre. */
export function splitBytes(name: string, bytes: Uint8Array, partBytes = PART_BYTES): SplitPart[] {
  const extension = extname(name);
  const stem = basename(name, extension);
  const count = Math.max(1, Math.ceil(bytes.length / partBytes));
  return Array.from({ length: count }, (_, index) => {
    const part = bytes.subarray(index * partBytes, (index + 1) * partBytes);
    const hash = sha256(part);
    return {
      fileName: `${stem}.${index + 1}-${count}.${hash.slice(0, 10)}${extension}`,
      bytes: part,
      sha256: hash,
    };
  });
}

/** Hay que ponerlo también en `worker.plugins`: Vite construye los workers por separado. */
export function splitFiles(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'tijo:split-files',
    enforce: 'pre',
    configResolved(resolved) {
      config = resolved;
    },
    async resolveId(source, importer) {
      if (!source.endsWith(QUERY)) return null;
      const file = source.slice(0, -QUERY.length);
      const resolved = await this.resolve(file, importer, { skipSelf: true });
      if (!resolved) throw new Error(`[tijo:split-files] no se encontró ${file}`);
      return PREFIX + resolved.id;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) return null;
      const path = id.slice(PREFIX.length);
      const name = basename(path);
      const bytes = readFileSync(path);
      const file: LargeFile = {
        name,
        size: bytes.length,
        sha256: sha256(bytes),
        parts:
          config.command === 'serve'
            ? // En desarrollo no hay límite: se sirve el archivo original, entero.
              [
                {
                  url: `${config.base}@fs/${normalizePath(path).replace(/^\//, '')}`,
                  size: bytes.length,
                  sha256: sha256(bytes),
                },
              ]
            : splitBytes(name, bytes).map((part) => {
                const fileName = `${config.build.assetsDir}/${part.fileName}`;
                this.emitFile({ type: 'asset', fileName, source: part.bytes });
                return {
                  url: config.base + fileName,
                  size: part.bytes.length,
                  sha256: part.sha256,
                };
              }),
      };
      return `export default ${JSON.stringify(file)};`;
    },
  };
}
