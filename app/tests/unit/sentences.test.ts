import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  detectLanguage,
  startsMidIdea,
  endsCut,
  isQuestion,
  countFillers,
  countNumbers,
  countBackReferences,
  isHookPhrase,
  isClosingPhrase,
  bare,
  fold,
} from '../../src/core/language';
import { flattenWords, splitSentences } from '../../src/core/sentences';
import { parseTranscript } from '../../src/core/transcript-parse';
import type { Transcript } from '../../src/core/types';
import { wordsFrom } from '../helpers/builders';

const read = (name: string) =>
  readFileSync(resolve(import.meta.dirname, '../fixtures', name), 'utf8');
const fixture = JSON.parse(read('transcript-3min.json')) as Transcript;

describe('splitSentences', () => {
  it('con las oraciones del guion, devuelve exactamente esas oraciones (42)', () => {
    const sentences = splitSentences(flattenWords(fixture));
    expect(sentences).toHaveLength(42);
    expect(sentences.map((s) => s.text)).toEqual(fixture.segments.map((s) => s.text));
    expect(sentences[0]?.pauseBefore).toBe(0);
  });

  it('también las encuentra cuando los cues de un SRT cortan las oraciones por la mitad', () => {
    const parsed = parseTranscript(read('realistic.srt'));
    if (!parsed.ok) throw new Error('no se pudo leer el SRT');
    const sentences = splitSentences(flattenWords(parsed.transcript));
    expect(sentences).toHaveLength(42);
    expect(sentences[0]?.text).toBe(
      '¿Sabes cuál es el error más común al montar un estudio en casa?',
    );
  });

  it('mide la pausa antes de cada oración', () => {
    const sentences = splitSentences(flattenWords(fixture));
    expect(sentences[11]?.pauseBefore).toBeGreaterThan(2); // la pausa de 2,2 s antes de "Ahora hablemos de la luz."
    expect(sentences[19]?.pauseBefore).toBeGreaterThan(1.7);
    expect(sentences[5]?.pauseBefore).toBeLessThan(1);
  });

  it('una pausa larga sin puntuación corta la oración, pero no con menos de 3 palabras', () => {
    const words = [
      ...wordsFrom(['uno dos tres']),
      ...wordsFrom(['cuatro cinco seis'], { start: 5 }),
    ];
    expect(splitSentences(words).map((s) => s.text)).toEqual(['uno dos tres', 'cuatro cinco seis']);

    const short = [...wordsFrom(['uno dos']), ...wordsFrom(['tres cuatro'], { start: 5 })];
    expect(splitSentences(short)).toHaveLength(1);
  });

  it('unos puntos suspensivos no cierran la oración si la frase sigue en minúscula', () => {
    const texts = (text: string) => splitSentences(wordsFrom([text])).map((s) => s.text);
    expect(texts('So did you say... that we should go? Yes.')).toEqual([
      'So did you say... that we should go?',
      'Yes.',
    ]);
    expect(texts('Y entonces… bueno, no sé. Otra cosa.')).toEqual([
      'Y entonces… bueno, no sé.',
      'Otra cosa.',
    ]);
    // Seguido de mayúscula, sí cierra.
    expect(texts('I was thinking... Anyway, here we go.')).toEqual([
      'I was thinking...',
      'Anyway, here we go.',
    ]);
  });

  it('parte una oración interminable (más de 40 palabras) por su mayor pausa', () => {
    const tokens = Array.from({ length: 60 }, (_, i) => `palabra${i}`);
    const words = wordsFrom([tokens.join(' ')]);
    // Una pausa más grande a la mitad (índice 30): el corte debe caer ahí.
    const shifted = words.map((w, i) =>
      i >= 30 ? { ...w, start: w.start + 0.5, end: w.end + 0.5 } : w,
    );
    const sentences = splitSentences(shifted);
    expect(sentences).toHaveLength(2);
    expect(sentences[0]?.words).toHaveLength(30);
    for (const s of sentences) expect(s.words.length).toBeLessThanOrEqual(40);
  });

  it('un signo ¿ en medio abre una oración nueva', () => {
    const words = wordsFrom(['sigamos con esto ¿qué pasa si falla']);
    expect(splitSentences(words).map((s) => s.text)).toEqual([
      'sigamos con esto',
      '¿qué pasa si falla',
    ]);
  });

  it('sin palabras no hay oraciones', () => {
    expect(splitSentences([])).toEqual([]);
  });
});

describe('language: utilidades', () => {
  it('fold y bare quitan tildes, mayúsculas y puntuación', () => {
    expect(fold('¿Cómo ESTÁS?')).toBe('¿como estas?');
    expect(bare('¿Cómo?')).toBe('como');
    expect(bare('"hola,"')).toBe('hola');
  });

  it('detecta el idioma, o "und" si no hay suficiente texto o es ambiguo', () => {
    expect(
      detectLanguage(
        'Esto es una prueba de que el texto está en español y que la gente lo entiende por los demás',
      ),
    ).toBe('es');
    expect(
      detectLanguage(
        'This is a test of the text that is in English and people can read it with all the other words',
      ),
    ).toBe('en');
    expect(detectLanguage('hola')).toBe('und');
    expect(detectLanguage('')).toBe('und');
  });

  it('arranques a media idea y finales cortados', () => {
    expect(startsMidIdea('es', ['Y', 'el'])).toBe(true);
    expect(startsMidIdea('es', ['Pero', 'aquí'])).toBe(true);
    expect(startsMidIdea('es', ['Eso', 'me'])).toBe(true);
    expect(startsMidIdea('es', ['Por', 'eso', 'lo'])).toBe(true);
    expect(startsMidIdea('es', ['El', 'audio'])).toBe(false);
    expect(startsMidIdea('en', ['And', 'then'])).toBe(true);
    expect(startsMidIdea('en', ['The', 'audio'])).toBe(false);
    expect(endsCut('es', 'casa.', true)).toBe(false);
    expect(endsCut('es', 'casa', false)).toBe(true);
    expect(endsCut('es', 'y', true)).toBe(true);
    expect(endsCut('en', 'of.', true)).toBe(true);
  });

  it('preguntas, ganchos, cierres, referencias, muletillas y cifras', () => {
    expect(isQuestion('¿Sabes qué pasó')).toBe(true);
    expect(isQuestion('Esto es una pregunta?')).toBe(true);
    expect(isQuestion('Esto es una afirmación.')).toBe(false);
    // Whisper a veces omite los signos: la tilde de la palabra interrogativa alcanza.
    for (const text of [
      'Para qué sirve el Polling Rate',
      'Por qué se nota el cambio.',
      'Cómo se configura el mouse',
      'Y cuánto cuesta uno bueno',
      'Qué es la sensibilidad',
    ])
      expect(isQuestion(text), text).toBe(true);
    for (const text of [
      'Como te decía antes, esto sirve.',
      'Cuando grabas, cierra la puerta.',
      'Porque el sensor es mejor.',
      'Para que se note, súbelo.',
      'Qué bueno quedó esto.',
      'Cómo me gusta este mouse!',
      'En cuál se nota más.',
      'Cómo no.',
    ])
      expect(isQuestion(text), text).toBe(false);
    expect(isHookPhrase('es', 'Este es el error más común de todos')).toBe(true);
    expect(isHookPhrase('es', 'Nadie te dice esto')).toBe(true);
    expect(isHookPhrase('es', 'Graba siempre en un cuarto')).toBe(false); // "siempre" solo es señal débil
    expect(isClosingPhrase('es', 'En resumen, cuida el audio')).toBe(true);
    expect(isClosingPhrase('en', 'The key is consistency')).toBe(true);
    expect(countBackReferences('es', 'Como te decía antes, esto sirve')).toBe(1);
    expect(countBackReferences('es', 'Esto es nuevo para todos')).toBe(0);
    expect(countFillers('es', 'Eh, o sea, como que no sé, este, bueno')).toBe(4);
    expect(countFillers('es', 'Un texto limpio sin muletillas')).toBe(0);
    expect(countNumbers('Cuesta 40 dólares y dura dos años')).toBe(2);
    expect(countNumbers('Sin cifras por aquí')).toBe(0);
  });
});
