// Proxy de IA: reenvía una petición a un proveedor que NO acepte llamadas directas del navegador (CORS).
//
// HOY NO SE USA: el 2026-12-22 Anthropic, OpenAI, Gemini y Groq aceptan llamadas directas, así que `UPSTREAMS` está
// vacío y la función responde 404 a todo. Es a propósito: la clave no pasa por ningún servidor si no hace falta. Si
// algún día un proveedor cierra el CORS, se agrega su fila aquí y su cliente (src/providers/llm/) llama a esta ruta.
//
// Reglas: solo POST, solo desde este mismo sitio, solo a las URL exactas de la lista (no es un proxy abierto), con un
// tope de tamaño, y sin guardar ni registrar nada: ni la clave, ni el texto, ni la respuesta.
// Límites de Netlify (verificados el 2026-12-22): 60 s por llamada y 6 MB por petición o respuesta.

export type Upstream = {
  url: string;
  /** Arma las cabeceras del proveedor con la clave que llegó en ESTA petición. */
  headers: (apiKey: string) => Record<string, string>;
};

const UPSTREAMS: Readonly<Record<string, Upstream>> = {};

const MAX_BODY_BYTES = 1_000_000; // unas 15 horas de transcripción: de sobra
const TIMEOUT_MS = 55_000; // menos que los 60 s de Netlify, para poder responder un error claro

const fail = (status: number, error: string) =>
  Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });

export function createProxy(
  upstreams: Readonly<Record<string, Upstream>>,
  fetchFn: typeof fetch = fetch,
) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') return fail(405, 'method');
    // Un navegador siempre manda `Origin` en un POST: sin ella, o con otra, no viene de Tijo.
    if (request.headers.get('origin') !== new URL(request.url).origin) return fail(403, 'origin');

    const name = request.headers.get('x-tijo-provider') ?? '';
    const upstream = Object.hasOwn(upstreams, name) ? upstreams[name] : undefined;
    if (!upstream) return fail(404, 'provider');
    const apiKey = request.headers.get('x-tijo-key') ?? '';
    if (!apiKey) return fail(401, 'key');
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES)
      return fail(413, 'size');
    const body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY_BYTES) return fail(413, 'size');

    try {
      const response = await fetchFn(upstream.url, {
        method: 'POST',
        headers: { ...upstream.headers(apiKey), 'content-type': 'application/json' },
        body,
        redirect: 'error', // una redirección podría llevar la clave a otro sitio
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const headers = new Headers({
        'content-type': response.headers.get('content-type') ?? 'application/json',
        'cache-control': 'no-store',
      });
      const retryAfter = response.headers.get('retry-after');
      if (retryAfter) headers.set('retry-after', retryAfter);
      return new Response(response.body, { status: response.status, headers });
    } catch {
      return fail(502, 'upstream'); // sin detalles: podrían incluir datos de la petición
    }
  };
}

export default createProxy(UPSTREAMS);

export const config = { path: '/api/llm-proxy' };
