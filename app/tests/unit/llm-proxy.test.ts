import { describe, expect, it, vi } from 'vitest';
import deployed, { createProxy } from '../../netlify/functions/llm-proxy';

const SITE = 'https://tijo.example';
const KEY = 'clave-de-prueba';
const post = (headers: Record<string, string> = {}, body = '{"a":1}') =>
  new Request(`${SITE}/api/llm-proxy`, {
    method: 'POST',
    headers: { origin: SITE, 'x-tijo-provider': 'demo', 'x-tijo-key': KEY, ...headers },
    body,
  });

function setup(answer: () => Promise<Response> = () => Promise.resolve(Response.json({ ok: 1 }))) {
  const upstream = vi.fn<typeof fetch>(answer);
  const proxy = createProxy(
    { demo: { url: 'https://api.demo.test/v1', headers: (key) => ({ 'x-key': key }) } },
    upstream,
  );
  return { upstream, proxy };
}

describe('llm-proxy', () => {
  it('reenvía a la URL fija del proveedor con la clave de esa petición', async () => {
    const { upstream, proxy } = setup();
    const response = await proxy(post());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: 1 });
    expect(upstream).toHaveBeenCalledTimes(1);
    const [url, init] = upstream.mock.calls[0] ?? [];
    expect(url).toBe('https://api.demo.test/v1');
    expect(init).toMatchObject({ redirect: 'error', headers: { 'x-key': KEY } });
  });

  it.each([
    ['otro método', new Request(`${SITE}/api/llm-proxy`, { headers: { origin: SITE } }), 405],
    ['otro sitio', post({ origin: 'https://malo.example' }), 403],
    ['sin origen', new Request(`${SITE}/x`, { method: 'POST', body: '{}' }), 403],
    ['proveedor fuera de la lista', post({ 'x-tijo-provider': 'otro' }), 404],
    ['nombre heredado del objeto', post({ 'x-tijo-provider': 'constructor' }), 404],
    ['sin clave', post({ 'x-tijo-key': '' }), 401],
    ['cuerpo enorme', post({}, 'x'.repeat(1_000_001)), 413],
  ])('rechaza: %s', async (_name, request, status) => {
    const { upstream, proxy } = setup();
    expect((await proxy(request)).status).toBe(status);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('si el proveedor no responde da un 502 sin detalles, y no registra nada', async () => {
    const log = vi.spyOn(console, 'log');
    const error = vi.spyOn(console, 'error');
    const { proxy } = setup(() => Promise.reject(new Error(`fallo con ${KEY}`)));
    const response = await proxy(post());
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain(KEY);
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('la función publicada no reenvía a nadie: ningún proveedor la necesita hoy', async () => {
    for (const provider of ['anthropic', 'openai', 'gemini', 'groq']) {
      expect((await deployed(post({ 'x-tijo-provider': provider }))).status).toBe(404);
    }
  });
});
