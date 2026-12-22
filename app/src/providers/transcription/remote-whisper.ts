// Whisper en la nube (Groq u OpenAI) con la clave de la persona. AQUÍ SÍ SALE EL AUDIO del navegador, directo al
// proveedor: quien crea este motor tiene que haber comprobado que la persona lo confirmó (ver processing-deps.ts).

import { z } from '@/core/zod';
import { languageCode, restorePunctuation } from '@/core/remote-words';
import type { RemoteTranscription } from '@/core/settings';
import { encodeWav } from '@/core/wav';
import { LlmError } from '../llm/errors';
import { requestJson, type HttpContext } from '../llm/http';
import { AI_PROVIDERS, REMOTE_WHISPER } from '../models';
import type { RawWord, ReadyInfo, TranscribeOptions, TranscriptionProvider } from './types';

const responseSchema = z.object({
  text: z.string().default(''),
  language: z.string().optional(),
  words: z.array(z.object({ word: z.string(), start: z.number(), end: z.number() })).nullish(),
});

export class RemoteWhisper implements TranscriptionProvider {
  readonly id: string;

  constructor(
    private readonly service: RemoteTranscription,
    private readonly http: Pick<HttpContext, 'apiKey' | 'fetchFn' | 'sleep'>,
  ) {
    this.id = `${service}-${REMOTE_WHISPER[service].model}`;
  }

  prepare(): Promise<ReadyInfo> {
    return Promise.resolve({ device: 'remote', service: AI_PROVIDERS[this.service].name });
  }

  private async send(audio: Float32Array, language: string | null, signal?: AbortSignal) {
    const { model, path } = REMOTE_WHISPER[this.service];
    const form = new FormData();
    // Un bloque de 5 min en WAV de 16 kHz pesa unos 10 MB; el tope de los dos servicios es 25 MB.
    form.append('file', new Blob([encodeWav(audio)], { type: 'audio/wav' }), 'audio.wav');
    form.append('model', model);
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');
    if (language) form.append('language', language);
    const raw = await requestJson(
      `${AI_PROVIDERS[this.service].origin}${path}`,
      { method: 'POST', headers: { authorization: `Bearer ${this.http.apiKey}` }, body: form },
      { ...this.http, signal },
    );
    const parsed = responseSchema.safeParse(raw);
    if (!parsed.success) throw new LlmError('invalid', 'Transcripción con otra forma');
    return parsed.data;
  }

  async transcribe(audio: Float32Array, options: TranscribeOptions): Promise<RawWord[]> {
    const { text, words } = await this.send(audio, options.language, options.signal);
    if (!words && text.trim() !== '') throw new LlmError('invalid', 'Sin tiempos por palabra');
    options.onProgress?.(1);
    return restorePunctuation(
      (words ?? []).map(({ word, start, end }) => ({ text: word, start, end })),
      text,
    );
  }

  async detectLanguage(
    audio: Float32Array,
    options: { signal?: AbortSignal } = {},
  ): Promise<string | null> {
    return languageCode((await this.send(audio, null, options.signal)).language);
  }

  dispose(): void {
    // No hay nada que liberar.
  }
}
