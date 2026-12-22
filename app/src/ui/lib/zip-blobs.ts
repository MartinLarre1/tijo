/**
 * Junta archivos ya comprimidos (MP4) en un ZIP, sin volver a comprimirlos. Los lee de a trozos: varios clips juntos
 * pueden pesar más de lo que conviene tener en memoria a la vez.
 */
export async function zipBlobs(files: readonly { name: string; blob: Blob }[]): Promise<Blob> {
  const { Zip, ZipPassThrough } = await import('fflate');
  const parts: BlobPart[] = [];
  let failure: Error | null = null;
  const zip = new Zip((error, chunk) => {
    if (error) failure = error;
    else parts.push(chunk);
  });
  for (const { name, blob } of files) {
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    const reader = blob.stream().getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      entry.push(value);
    }
    entry.push(new Uint8Array(0), true);
    // Un Blob puede quedar en disco; los trozos sueltos, no.
    parts.splice(0, parts.length, new Blob(parts));
  }
  zip.end();
  if (failure) throw failure as Error;
  return new Blob(parts, { type: 'application/zip' });
}
