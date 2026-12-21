// `reportError()` NO envía nada a ningún lado: solo arma un texto con detalles técnicos y lo copia
// al portapapeles para que la persona lo pegue donde quiera. Sin telemetría.

/** Texto con detalles técnicos. No incluye el video, la transcripción ni datos personales. */
export function buildErrorReport(error: unknown): string {
  const err = error instanceof Error ? error : new Error(String(error));
  return [
    `Tijo ${__APP_VERSION__}`,
    `Fecha: ${new Date().toISOString()}`,
    `Ruta: ${window.location.pathname}`,
    `Navegador: ${navigator.userAgent}`,
    '',
    `${err.name}: ${err.message}`,
    err.stack ?? '(sin stack)',
  ].join('\n');
}

/** Copia texto al portapapeles. Devuelve false si el navegador no lo permite. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Respaldo para contextos sin la API moderna del portapapeles.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}

/** Deja el error en la consola local y copia los detalles técnicos. Devuelve si se pudo copiar. */
export async function reportError(error: unknown): Promise<boolean> {
  console.error(error);
  return copyText(buildErrorReport(error));
}
