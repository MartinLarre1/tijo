import { describe, expect, it } from 'vitest';
import {
  ACCEPT_ANY,
  classifyFile,
  detectTranscriptFormat,
  extensionOf,
  isCommonFormat,
} from '../../src/core/files';

describe('extensionOf', () => {
  it('devuelve la extensión en minúsculas y vacío si no hay', () => {
    expect(extensionOf('Video.Final.MP4')).toBe('mp4');
    expect(extensionOf('audio.m4a')).toBe('m4a');
    expect(extensionOf('sinextension')).toBe('');
    expect(extensionOf('termina.')).toBe('');
    expect(extensionOf('.oculto')).toBe('');
  });
});

describe('classifyFile', () => {
  it.each([
    ['a.mp4', 'video'],
    ['a.MOV', 'video'],
    ['a.mkv', 'video'],
    ['a.webm', 'video'],
    ['a.avi', 'video'],
    ['a.mp3', 'audio'],
    ['a.wav', 'audio'],
    ['a.m4a', 'audio'],
    ['a.flac', 'audio'],
    ['a.srt', 'transcript'],
    ['a.vtt', 'transcript'],
    ['a.txt', 'transcript'],
    ['a.pdf', 'unknown'],
    ['a.exe', 'unknown'],
    ['sin-extension', 'unknown'],
  ] as const)('%s -> %s', (name, kind) => {
    expect(classifyFile(name)).toBe(kind);
  });

  it('sin extensión conocida usa el tipo MIME', () => {
    expect(classifyFile('captura', 'video/quicktime')).toBe('video');
    expect(classifyFile('nota', 'audio/ogg')).toBe('audio');
    expect(classifyFile('subs', 'text/vtt')).toBe('transcript');
    expect(classifyFile('doc', 'application/pdf')).toBe('unknown');
  });

  it('la extensión manda sobre el MIME', () => {
    expect(classifyFile('a.srt', 'video/mp4')).toBe('transcript');
  });
});

describe('isCommonFormat y accept', () => {
  it('distingue los formatos que Tijo declara compatibles de los "dudosos"', () => {
    expect(isCommonFormat('a.mp4')).toBe(true);
    expect(isCommonFormat('a.srt')).toBe(true);
    expect(isCommonFormat('a.avi')).toBe(false);
    expect(isCommonFormat('a.flac')).toBe(false);
  });

  it('el valor de accept lista extensiones con punto', () => {
    expect(ACCEPT_ANY.split(',')).toEqual(
      expect.arrayContaining([
        '.mp4',
        '.mov',
        '.mkv',
        '.webm',
        '.mp3',
        '.wav',
        '.m4a',
        '.srt',
        '.vtt',
        '.txt',
      ]),
    );
  });
});

describe('detectTranscriptFormat', () => {
  it('reconoce VTT, SRT (con coma o punto, BOM y saltos de Windows) y texto', () => {
    expect(detectTranscriptFormat('WEBVTT\n\n00:00.000 --> 00:02.000\nHola')).toBe('vtt');
    expect(detectTranscriptFormat('\uFEFFWEBVTT')).toBe('vtt');
    expect(detectTranscriptFormat('1\r\n00:00:01,000 --> 00:00:03,500\r\nHola')).toBe('srt');
    expect(detectTranscriptFormat('1\n00:00:01.000 --> 00:00:03.500\nHola')).toBe('srt');
    expect(detectTranscriptFormat('Solo un texto sin tiempos.')).toBe('txt');
    expect(detectTranscriptFormat('')).toBe('txt');
  });
});
