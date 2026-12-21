import { describe, expect, it } from 'vitest';
import { parseTranscript } from '../../src/core/transcript-parse';
import type { Segment } from '../../src/core/types';
import { segmentsToVtt, vttTimestamp } from '../../src/core/vtt';

const segment = (id: number, start: number, end: number, text: string): Segment => ({
  id: `s${id}`,
  start,
  end,
  text,
  words: [],
});

describe('vttTimestamp', () => {
  it('formatea horas, minutos, segundos y milisegundos', () => {
    expect(vttTimestamp(0)).toBe('00:00:00.000');
    expect(vttTimestamp(3725.5)).toBe('01:02:05.500');
    expect(vttTimestamp(59.9996)).toBe('00:01:00.000');
    expect(vttTimestamp(36000)).toBe('10:00:00.000');
  });

  it('un valor negativo o inválido da cero', () => {
    expect(vttTimestamp(-4)).toBe('00:00:00.000');
    expect(vttTimestamp(Number.NaN)).toBe('00:00:00.000');
    expect(vttTimestamp(Number.POSITIVE_INFINITY)).toBe('00:00:00.000');
  });
});

describe('segmentsToVtt', () => {
  it('empieza con la cabecera y escribe un cue por segmento', () => {
    const vtt = segmentsToVtt([segment(1, 1, 2.5, 'Hola'), segment(2, 3, 4, 'Adiós')]);
    expect(vtt).toBe(
      [
        'WEBVTT',
        '',
        '00:00:01.000 --> 00:00:02.500',
        'Hola',
        '',
        '00:00:03.000 --> 00:00:04.000',
        'Adiós',
        '',
      ].join('\n'),
    );
  });

  it('recorta el final de un cue que pisa al siguiente', () => {
    const vtt = segmentsToVtt([segment(1, 0, 5, 'Uno'), segment(2, 3, 6, 'Dos')]);
    expect(vtt).toContain('00:00:00.000 --> 00:00:03.000\nUno');
    expect(vtt).toContain('00:00:03.000 --> 00:00:06.000\nDos');
  });

  it('omite los cues sin duración o sin texto', () => {
    const vtt = segmentsToVtt([
      segment(1, 5, 5, 'sin duración'),
      segment(2, 6, 7, '   '),
      segment(3, 8, 9, 'sí'),
    ]);
    expect(vtt).not.toContain('sin duración');
    expect(vtt.match(/-->/g)).toHaveLength(1);
    expect(vtt).toContain('sí');
  });

  it('escapa lo que el formato interpretaría como marcas, y una flecha dentro del texto', () => {
    const vtt = segmentsToVtt([segment(1, 0, 2, 'a < b & c > d --> e')]);
    expect(vtt).toContain('a &lt; b &amp; c &gt; d -&gt; e');
    expect(vtt.match(/-->/g)).toHaveLength(1); // solo la línea de tiempo
  });

  it('sin segmentos solo queda la cabecera', () => {
    expect(segmentsToVtt([])).toBe('WEBVTT\n');
  });

  it('ida y vuelta: nuestro propio parser lee el resultado y recupera texto y tiempos', () => {
    const original = [
      segment(1, 0.5, 3.25, '¿Qué pasa si a < b & c?'),
      segment(2, 4, 7.125, 'Una segunda línea, con coma.'),
    ];
    const parsed = parseTranscript(segmentsToVtt(original));
    if (!parsed.ok) throw new Error('no se pudo leer');
    expect(parsed.transcript.segments.map((s) => s.text)).toEqual(original.map((s) => s.text));
    parsed.transcript.segments.forEach((s, i) => {
      expect(s.start).toBeCloseTo(original[i]?.start ?? -1, 3);
      expect(s.end).toBeCloseTo(original[i]?.end ?? -1, 3);
    });
  });
});
