import { describe, expect, it, vi } from 'vitest';
import { languageCode, restorePunctuation } from '../../src/core/remote-words';
import { encodeWav } from '../../src/core/wav';
import { RemoteWhisper } from '../../src/providers/transcription/remote-whisper';

const at = (text: string, i: number) => ({ text, start: i, end: i + 0.5 });

describe('encodeWav', () => {
  it('escribe una cabecera RIFF correcta y las muestras', () => {
    const view = new DataView(encodeWav(new Float32Array([0, 1, -1])));
    const ascii = (from: number) =>
      String.fromCharCode(...Array.from({ length: 4 }, (_, i) => view.getUint8(from + i)));
    expect([ascii(0), ascii(8), ascii(12), ascii(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(view.byteLength).toBe(50);
    expect(view.getUint32(4, true)).toBe(42);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(40, true)).toBe(6);
    expect(view.getInt16(46, true)).toBeGreaterThan(32000);
  });
  it('un bloque de 5 min y 2 s cabe de sobra en 25 MB', () => {
    expect(encodeWav(new Float32Array(302 * 16000)).byteLength).toBeLessThan(10_000_000);
  });
});

describe('restorePunctuation', () => {
  it('devuelve a cada palabra su puntuación y mayúsculas', () => {
    const words = ['hola', 'qué', 'tal', 'bien'].map(at);
    expect(restorePunctuation(words, 'Hola. ¿Qué tal? Bien...').map((w) => w.text)).toEqual([
      'Hola.',
      '¿Qué',
      'tal?',
      'Bien...',
    ]);
  });
  it('se reencuentra tras una palabra que no coincide y descarta tiempos rotos', () => {
    const words = [at('uno', 0), at('2', 1), at('tres', 2), { text: 'x', start: NaN, end: 1 }];
    expect(restorePunctuation(words, 'Uno, dos, tres.').map((w) => w.text)).toEqual([
      'Uno,',
      '2',
      'tres.',
    ]);
  });
});

it('languageCode entiende nombres y códigos', () => {
  expect(['Spanish', 'english', 'swedish', 'pt', 'castilian'].map(languageCode)).toEqual([
    'es',
    'en',
    'sv',
    'pt',
    'es',
  ]);
  expect(languageCode('klingon')).toBeNull();
  expect(languageCode(undefined)).toBeNull();
});

describe('RemoteWhisper', () => {
  const setup = (reply: unknown) => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(Response.json(reply)));
    return { fetchFn, whisper: new RemoteWhisper('groq', { apiKey: 'gsk_x', fetchFn }) };
  };
  it('envía un WAV con tiempos por palabra y devuelve las palabras con puntuación', async () => {
    const { fetchFn, whisper } = setup({
      text: 'Hola a todos.',
      words: [
        { word: 'Hola', start: 0, end: 0.4 },
        { word: 'a', start: 0.4, end: 0.5 },
        { word: 'todos', start: 0.5, end: 1 },
      ],
    });
    const words = await whisper.transcribe(new Float32Array(1600), { language: 'es' });
    expect(words.map((w) => w.text)).toEqual(['Hola', 'a', 'todos.']);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
    const form = init?.body as FormData;
    expect(form.get('language')).toBe('es');
    expect(form.get('timestamp_granularities[]')).toBe('word');
    expect((form.get('file') as File).type).toBe('audio/wav');
  });
  it('un silencio da cero palabras; texto sin tiempos es un error, no una transcripción vacía', async () => {
    const audio = new Float32Array(10);
    expect(await setup({ text: ' ' }).whisper.transcribe(audio, { language: null })).toEqual([]);
    await expect(
      setup({ text: 'Hola' }).whisper.transcribe(audio, { language: null }),
    ).rejects.toMatchObject({ kind: 'invalid' });
  });
  it('detecta el idioma sin forzar ninguno', async () => {
    const { fetchFn, whisper } = setup({ text: 'Hi', language: 'English' });
    expect(await whisper.detectLanguage(new Float32Array(10))).toBe('en');
    expect((fetchFn.mock.calls[0]?.[1]?.body as FormData).has('language')).toBe(false);
  });
});
