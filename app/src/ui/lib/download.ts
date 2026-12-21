/** Descarga un archivo generado en el navegador (nada pasa por ningún servidor). */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Se libera la URL un poco después: algunos navegadores necesitan que siga viva al iniciar la descarga.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
