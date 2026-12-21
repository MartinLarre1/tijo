import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseTranscript } from '../../src/core/transcript-parse';
import type { Transcript } from '../../src/core/types';

const fixture = (name: string) =>
  readFileSync(resolve(import.meta.dirname, '../fixtures', name), 'utf8');
const NOW = '2026-01-01T00:00:00.000Z';

function ok(input: string) {
  const result = parseTranscript(input, { now: NOW });
  if (!result.ok) throw new Error(`se esperaba éxito, salió ${result.error}`);
  return result;
}

describe('parseTranscript: casos sencillos', () => {
  it('lee un SRT básico', () => {
    const { transcript, format } = ok(
      '1\n00:00:01,000 --> 00:00:03,500\nHola a todos.\n\n2\n00:00:04,000 --> 00:00:06,000\nBienvenidos.\n',
    );
    expect(format).toBe('srt');
    expect(transcript.segments.map((s) => [s.start, s.end, s.text])).toEqual([
      [1, 3.5, 'Hola a todos.'],
      [4, 6, 'Bienvenidos.'],
    ]);
    expect(transcript.duration).toBe(6);
    expect(transcript.provider).toBe('import-srt');
    expect(transcript.wordTimings).toBe('estimated');
    expect(transcript.createdAt).toBe(NOW);
  });

  it.each([
    ['coma', '00:00:01,500 --> 00:00:02,500', 1.5, 2.5],
    ['punto', '00:00:01.500 --> 00:00:02.500', 1.5, 2.5],
    ['un dígito de ms ("5" = 500 ms)', '00:00:01,5 --> 00:00:02,5', 1.5, 2.5],
    ['dos dígitos ("05" = 50 ms)', '00:00:01,05 --> 00:00:02,25', 1.05, 2.25],
    ['sin horas (VTT corto)', '00:01.500 --> 00:02.500', 1.5, 2.5],
    ['con horas', '01:00:01,000 --> 01:00:02,000', 3601, 3602],
  ])('tiempos con %s', (_name, timing, start, end) => {
    const { transcript } = ok(`${timing}\nHola\n`);
    expect(transcript.segments[0]).toMatchObject({ start, end });
  });

  it('un texto sin tiempos no sirve para ideas: noTimings', () => {
    expect(parseTranscript('Hola mundo, esto es solo texto.')).toEqual({
      ok: false,
      error: 'noTimings',
    });
  });

  it('vacío o solo espacios: empty', () => {
    expect(parseTranscript('')).toEqual({ ok: false, error: 'empty' });
    expect(parseTranscript('  \n\n \uFEFF ')).toEqual({ ok: false, error: 'empty' });
  });

  it('tiempos sin texto: noCues', () => {
    expect(
      parseTranscript('1\n00:00:01,000 --> 00:00:02,000\n\n2\n00:00:03,000 --> 00:00:04,000\n'),
    ).toEqual({
      ok: false,
      error: 'noCues',
    });
  });

  it('ordena los cues desordenados', () => {
    const { transcript } = ok(
      '00:00:05,000 --> 00:00:06,000\nSegundo\n\n00:00:01,000 --> 00:00:02,000\nPrimero\n',
    );
    expect(transcript.segments.map((s) => s.text)).toEqual(['Primero', 'Segundo']);
    expect(transcript.segments.map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it('une las líneas de un cue y limpia etiquetas, entidades y marcas ASS', () => {
    const { transcript } = ok(
      '1\n00:00:01,000 --> 00:00:03,000\n{\\an8}<i>Tom &amp; Jerry</i>\nson <b>amigos</b> &lt;3\n',
    );
    expect(transcript.segments[0]?.text).toBe('Tom & Jerry son amigos <3');
  });

  it('descarta los cues que no son habla ([Música], ♪, (aplausos))', () => {
    const result = ok(
      '00:00:01,000 --> 00:00:02,000\n[Música]\n\n00:00:03,000 --> 00:00:04,000\n♪ ♪\n\n00:00:05,000 --> 00:00:06,000\nHola\n',
    );
    expect(result.transcript.segments.map((s) => s.text)).toEqual(['Hola']);
    expect(result.warnings).toContain('nonSpeechDropped');
  });

  it('un cue sin duración recibe una mínima y avisa', () => {
    const result = ok('00:00:05,000 --> 00:00:05,000\nHola de nuevo amigos\n');
    const segment = result.transcript.segments[0];
    expect(segment && segment.end > segment.start).toBe(true);
    expect(result.warnings).toContain('zeroDurationFixed');
  });
});

describe('parseTranscript: palabras con tiempo estimado', () => {
  it('reparte el cue entre sus palabras sin huecos y en orden', () => {
    const { transcript } = ok('00:00:10,000 --> 00:00:14,000\nUna frase de cinco palabras\n');
    const words = transcript.segments[0]?.words ?? [];
    expect(words.map((w) => w.text)).toEqual(['Una', 'frase', 'de', 'cinco', 'palabras']);
    expect(words[0]?.start).toBe(10);
    expect(words[words.length - 1]?.end).toBe(14);
    for (let i = 1; i < words.length; i += 1) {
      expect(words[i]?.start).toBeCloseTo(words[i - 1]?.end ?? 0, 2);
      expect((words[i]?.end ?? 0) > (words[i]?.start ?? 0)).toBe(true);
    }
    // Las palabras largas ocupan más tiempo que las cortas.
    const duration = (i: number) => (words[i]?.end ?? 0) - (words[i]?.start ?? 0);
    expect(duration(4)).toBeGreaterThan(duration(2));
  });
});

describe('parseTranscript: fixture realista (BOM, CRLF, rarezas)', () => {
  const srt = fixture('realistic.srt');
  const reference = JSON.parse(fixture('transcript-3min.json')) as Transcript;

  // Los mismos cues que generó make-fixtures.mjs: 8 palabras por cue sin cruzar oraciones.
  const cues = reference.segments.flatMap((segment) => {
    const out: { start: number; end: number }[] = [];
    for (let i = 0; i < segment.words.length; i += 8) {
      const chunk = segment.words.slice(i, i + 8);
      out.push({ start: chunk[0]?.start ?? 0, end: chunk[chunk.length - 1]?.end ?? 0 });
    }
    return out;
  });

  it('el archivo realmente trae las rarezas que dice traer', () => {
    expect(srt.startsWith('\uFEFF')).toBe(true);
    expect(srt).toContain('\r\n');
    expect(srt).toContain('<i>');
    expect(srt).toContain('{\\an8}');
    expect(srt).toContain('&nbsp;');
    expect(srt).toMatch(/\d\d:\d\d:\d\d,\d --> \d\d:\d\d:\d\d,\d\r/); // milisegundos de un dígito
    expect(srt).toMatch(/\d\d:\d\d:\d\d\.\d{3} -->/); // punto en vez de coma
    expect(srt).toMatch(/\r\n\r\n\r\n/); // líneas en blanco de más
  });

  it('lo interpreta completo: mismos cues, mismos tiempos, texto limpio', () => {
    const { transcript } = ok(srt);
    expect(transcript.segments).toHaveLength(cues.length);
    transcript.segments.forEach((segment, i) => {
      // El cue 14 se escribió con milisegundos de un dígito (redondeado a décimas): error de hasta 0,05 s.
      const tolerance = i === 13 ? 0.051 : 0.002;
      const startError = Math.abs(segment.start - (cues[i]?.start ?? 0));
      const endError = Math.abs(segment.end - (cues[i]?.end ?? 0));
      expect(startError, `inicio del cue ${i + 1}`).toBeLessThan(tolerance);
      expect(endError, `fin del cue ${i + 1}`).toBeLessThan(tolerance);
    });
    const all = transcript.segments.map((s) => s.text).join(' ');
    expect(all).not.toMatch(/[<>{}]|&amp;|\uFEFF|\r/);
    expect(all).toContain('¿Sabes cuál es el');
    expect(transcript.language).toBe('es');
    expect(transcript.duration).toBeCloseTo(reference.duration, 2);
  });

  it('un cue al que le falta el número no se pierde', () => {
    const { transcript } = ok(srt);
    // El cue 27 va sin índice: su texto debe estar presente.
    const text = transcript.segments[26]?.text ?? '';
    expect(text.length).toBeGreaterThan(5);
  });
});

describe('parseTranscript: fixture VTT con rarezas', () => {
  const result = ok(fixture('quirks.vtt'));
  const texts = result.transcript.segments.map((s) => s.text);

  it('ignora la cabecera, NOTE, STYLE e identificadores de cue', () => {
    const all = texts.join(' ');
    expect(all).not.toMatch(/WEBVTT|NOTE|STYLE|comentario|color: yellow|intro/);
    expect(result.format).toBe('vtt');
    expect(result.transcript.provider).toBe('import-vtt');
  });

  it('quita etiquetas de voz, de clase y marcas de tiempo internas, y recuerda quién habla', () => {
    expect(texts[0]).toBe('¿Sabes cuál es el error más común al');
    expect(result.transcript.segments[0]?.speaker).toBe('Ana');
    expect(texts.join(' ')).not.toMatch(/<|>|\d\d:\d\d:\d\d\.\d{3}/);
  });

  it('mezcla horas opcionales en el mismo archivo', () => {
    expect(result.transcript.segments[1]?.start).toBeCloseTo(3.943, 3);
    expect(result.transcript.segments[1]?.end).toBeCloseTo(5.827, 3);
  });

  it('junta los subtítulos rodantes sin repetir líneas y arregla los solapes', () => {
    const rolling = texts.filter((t) => /rodante|nueva|final/.test(t));
    expect(rolling).toEqual([
      'Primera línea del rodante',
      'Segunda línea nueva',
      'Tercera línea final',
    ]);
    expect(result.warnings).toEqual(
      expect.arrayContaining(['rollingCaptionsMerged', 'overlapsFixed']),
    );
    const segments = result.transcript.segments;
    for (let i = 1; i < segments.length; i += 1) {
      expect(segments[i]?.start ?? 0).toBeGreaterThanOrEqual(segments[i - 1]?.end ?? 0);
    }
  });

  it('corrige el cue sin duración y descarta [Música]', () => {
    expect(texts).toContain('Cue sin duración que se debe corregir');
    expect(texts).not.toContain('[Música]');
    expect(result.warnings).toEqual(
      expect.arrayContaining(['zeroDurationFixed', 'nonSpeechDropped']),
    );
  });
});

describe('parseTranscript: subtítulos rodantes de dos líneas', () => {
  it('cada cue repite la segunda línea del anterior: no se duplica nada', () => {
    const { transcript } = ok(
      [
        '00:00:00.000 --> 00:00:02.000',
        'hola a todos',
        'bienvenidos al canal',
        '',
        '00:00:02.000 --> 00:00:04.000',
        'bienvenidos al canal',
        'hoy hablamos de audio',
        '',
        '00:00:04.000 --> 00:00:06.000',
        'hoy hablamos de audio',
        'y de luz',
      ].join('\n'),
    );
    expect(transcript.segments.map((s) => s.text).join(' ')).toBe(
      'hola a todos bienvenidos al canal hoy hablamos de audio y de luz',
    );
  });
});
