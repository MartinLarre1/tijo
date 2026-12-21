import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateXmeml } from '../../scripts/validate-xml.ts';
import { buildBundle, zipFiles, type ExportFormat } from '../../src/core/export/bundle';
import { buildCsv, csvCell } from '../../src/core/export/csv';
import { buildEdl } from '../../src/core/export/edl';
import { basicMotion, buildFcp7Xml, pathUrl } from '../../src/core/export/fcp7xml';
import {
  fileNameFor,
  planExport,
  uniqueNames,
  type PlanSettings,
} from '../../src/core/export/plan';
import {
  chosenFrameRate,
  DEFAULT_EXPORT_SETTINGS,
  exportQueue,
  moveItem,
  queueDuration,
} from '../../src/core/export/queue';
import { clipCues, toSrt, toVtt } from '../../src/core/export/subtitles';
import type { FlatWord } from '../../src/core/sentences';
import type { Idea } from '../../src/core/types';

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/export/${name}`, import.meta.url), 'utf8');

const idea = (id: string, start: number, end: number, extra: Partial<Idea> = {}): Idea => ({
  id,
  projectId: 'p1',
  start,
  end,
  title: `Idea ${id}`,
  hook: '',
  why: [],
  tags: [],
  score: 72.4,
  status: 'selected',
  origin: 'heuristic',
  ...extra,
});

const settings: PlanSettings = {
  fps: 25,
  width: 1080,
  template: '{proyecto}_{n}_{titulo}',
  sequenceMode: 'single',
  handles: 0,
};

const source = { fileName: 'charla.mp4', kind: 'video' as const, duration: 120 };
const ideas = [
  idea('a', 10, 25.5, { title: '¿Por qué la luz?' }),
  idea('b', 60.2, 75, { title: 'El final' }),
];
const plan = (overrides: Partial<PlanSettings> = {}, list: Idea[] = ideas) =>
  planExport({
    projectName: 'Mi charla',
    source,
    duration: 120,
    ideas: list,
    settings: { ...settings, ...overrides },
  });

const word = (text: string, start: number, end: number): FlatWord => ({
  text,
  start,
  end,
  segmentId: 's1',
});
const words = [
  word('Hola', 10.2, 10.6),
  word('a', 10.6, 10.8),
  word('todos.', 10.8, 11.4),
  word('Hoy', 12, 12.3),
  word('hablamos', 12.3, 12.9),
  word('de', 12.9, 13),
  word('luz.', 13, 13.5),
];
const edits = (start: number, end: number, extra: Record<string, unknown> = {}) => ({
  start,
  end,
  crop: { mode: 'center' as const, x: 0.5, ratio: '9:16' as const },
  captions: { style: 'highlight' as const, fontSize: 80, position: 0.75, lines: 2 as const },
  ...extra,
});

describe('plan', () => {
  it('redondea entrada y salida una vez y acumula la línea de tiempo en cuadros', () => {
    const { clips, sequences } = plan();
    expect(clips.map((c) => [c.srcIn, c.srcOut])).toEqual([
      [250, 638],
      [1505, 1875],
    ]);
    expect(sequences).toHaveLength(1);
    expect(sequences[0]?.items.map((i) => [i.recIn, i.recOut])).toEqual([
      [0, 388],
      [388, 758],
    ]);
    expect(sequences[0]).toMatchObject({ width: 1080, height: 1920, duration: 758 });
  });

  it('los handles se suman sin salirse del video y se limitan a 10 s', () => {
    const near = [idea('a', 0.5, 5), idea('b', 110, 119.5)];
    const { clips } = plan({ handles: 2 }, near);
    expect(clips.map((c) => [c.srcIn, c.srcOut])).toEqual([
      [0, 175],
      [2700, 3000],
    ]);
    expect(plan({ handles: 99 }).settings.handles).toBe(10);
    expect(plan({ handles: -3 }).settings.handles).toBe(0);
  });

  it('una secuencia por clip respeta el formato de cada clip', () => {
    const square = idea('c', 30, 40, {
      edits: edits(30, 40, { crop: { mode: 'center', x: 0.5, ratio: '1:1' } }),
    });
    const { sequences } = plan({ sequenceMode: 'perClip', width: 720 }, [ideas[0]!, square]);
    expect(sequences.map((s) => [s.width, s.height, s.duration])).toEqual([
      [720, 1280, 388],
      [720, 720, 250],
    ]);
    expect(sequences.every((s) => s.items[0]?.recIn === 0)).toBe(true);
  });

  it('nombres de archivo seguros y sin repetir', () => {
    const values = { project: 'Mi charla', n: 1, title: '¿Por qué la luz?' };
    expect(fileNameFor('{proyecto}_{n}_{titulo}', values)).toBe('mi-charla_01_por-que-la-luz');
    expect(fileNameFor('', { project: 'X', n: 3, title: 'Año ñandú' })).toBe('x_03_ano-nandu');
    expect(fileNameFor('clip {n} / {titulo}', { project: 'X', n: 2, title: 'a:b' })).toBe(
      'clip-02-a-b',
    );
    expect(fileNameFor('{nada}', { project: 'X', n: 4, title: 'T' })).toBe('04');
    expect(fileNameFor('../{n}', { project: 'X', n: 4, title: 'T' })).toBe('04');
    expect(uniqueNames(['a', 'A', 'a', 'b'])).toEqual(['a', 'A-2', 'a-3', 'b']);
  });
});

describe('EDL', () => {
  it('coincide con el archivo esperado (calculado a mano)', () => {
    const p = plan();
    expect(buildEdl(p, p.sequences[0]!, source)).toBe(fixture('charla-25fps.edl'));
  });

  it('solo audio: una línea por evento; 29,97 non-drop', () => {
    const p = plan({ fps: 29.97 }, [idea('a', 10, 12)]);
    const edl = buildEdl(p, p.sequences[0]!, { fileName: 'pod.mp3', kind: 'audio' });
    // 10 s = 299,7 cuadros -> 300 = 00:00:10:00; 12 s = 359,64 -> 360 = 00:00:12:00; dura 60 cuadros.
    expect(edl).toContain(
      '001  AX       A     C        00:00:10:00 00:00:12:00 01:00:00:00 01:00:02:00',
    );
    expect(edl).not.toMatch(/ V {5}C/);
  });

  it('un título con saltos de línea no rompe el formato', () => {
    const p = planExport({ projectName: 'Uno\nDos', source, duration: 120, ideas, settings });
    expect(buildEdl(p, p.sequences[0]!, source).split('\n')[0]).toBe('TITLE: Tijo - Uno Dos');
  });
});

describe('XML de Final Cut 7', () => {
  it('coincide con el archivo esperado y pasa la validación estructural', () => {
    const p = plan();
    const xml = buildFcp7Xml(p, p.sequences[0]!, { ...source, width: 1920, height: 1080 });
    expect(xml).toBe(fixture('charla-25fps.xml'));
    expect(validateXmeml(xml)).toEqual([]);
  });

  it('cada secuencia por clip y un proyecto de solo audio también son válidos', () => {
    const p = plan({ sequenceMode: 'perClip', fps: 29.97, handles: 1 });
    for (const sequence of p.sequences) {
      expect(validateXmeml(buildFcp7Xml(p, sequence, source))).toEqual([]);
      const audio = buildFcp7Xml(p, sequence, { ...source, kind: 'audio' });
      expect(validateXmeml(audio)).toEqual([]);
      expect(audio).not.toContain('<video>');
      expect(audio).toContain('<ntsc>TRUE</ntsc>');
    }
  });

  it('el validador detecta los errores que debe detectar', () => {
    const p = plan();
    const xml = buildFcp7Xml(p, p.sequences[0]!, source);
    const broken = (from: string, to: string) => validateXmeml(xml.replace(from, to)).join(' | ');
    expect(broken('<end>388</end>', '<end>400</end>')).toMatch(/end - start/);
    expect(broken('<in>1505</in>', '<in>1505.5</in>')).toMatch(/entero/);
    expect(broken('<start>388</start>', '<start>300</start>')).toMatch(/solapa/);
    expect(broken('<linkclipref>clipitem-2-a', '<linkclipref>nada')).toMatch(/linkclipref/);
    expect(broken('<duration>758</duration>', '<duration>700</duration>')).toMatch(/duration/);
    expect(broken('<file id="file-1">', '<file id="otro">')).toMatch(/no se define/);
    expect(validateXmeml('<xmeml><sequence>').join()).toMatch(/mal formado/);
  });

  it('escapa nombres y arma la ruta como URL', () => {
    expect(pathUrl('mi video #1 (final).mp4')).toBe(
      'file://localhost/mi%20video%20%231%20%28final%29.mp4',
    );
    const p = plan({}, [idea('a', 1, 3, { title: 'A & <b>' })]);
    const xml = buildFcp7Xml(p, p.sequences[0]!, { ...source, fileName: 'a&b.mp4' });
    expect(xml).toContain('<name>A &amp; &lt;b&gt;</name>');
    expect(xml).toContain('<pathurl>file://localhost/a%26b.mp4</pathurl>');
    expect(validateXmeml(xml)).toEqual([]);
  });

  it('Basic Motion: escala para llenar el alto y desplaza según el encuadre', () => {
    const wide = { width: 1920, height: 1080 };
    const vertical = { width: 1080, height: 1920, ratio: '9:16' as const };
    expect(basicMotion(wide, { mode: 'center', x: 0.5, ratio: '9:16' }, vertical)).toEqual({
      scale: 177.778,
      horiz: 0,
      vert: 0,
    });
    // Encuadre centrado en x = 480 px: la imagen se corre 480 × 1,7778 = 853,3 px a la derecha (0,79 del ancho).
    const left = basicMotion(wide, { mode: 'manual', x: 0.25, ratio: '9:16' }, vertical);
    expect(left.scale).toBe(177.778);
    expect(left.horiz).toBeCloseTo(0.790123, 5);
    expect(basicMotion(wide, { mode: 'contain', x: 0.5, ratio: '9:16' }, vertical)).toEqual({
      scale: 56.25,
      horiz: 0,
      vert: 0,
    });
  });
});

describe('subtítulos', () => {
  it('SRT del clip: cuenta desde el inicio del clip (archivo esperado, calculado a mano)', () => {
    const p = plan();
    expect(toSrt(clipCues(words, p.clips[0]!, p.rate))).toBe(fixture('clip-1.srt'));
  });

  it('con handles, el tiempo cuenta desde el primer cuadro con el handle', () => {
    const p = plan({ handles: 1 });
    expect(clipCues(words, p.clips[0]!, p.rate)[0]?.start).toBeCloseTo(1.2, 6);
  });

  it('respeta las correcciones de texto y el VTT escapa', () => {
    const edited = idea('a', 10, 25.5, {
      edits: edits(10, 25.5, {
        captions: {
          style: 'highlight',
          fontSize: 80,
          position: 0.75,
          lines: 2,
          textOverrides: { '0': 'Hola<3' },
        },
      }),
    });
    const p = plan({}, [edited]);
    const cues = clipCues(words, p.clips[0]!, p.rate);
    expect(cues[0]?.lines).toEqual(['Hola<3 a todos.']);
    expect(toVtt(cues)).toContain('00:00:00.200 --> 00:00:01.400\nHola&lt;3 a todos.');
    expect(toVtt(cues).startsWith('WEBVTT\n\n')).toBe(true);
  });

  it('nunca más de 2 líneas de 42 caracteres', () => {
    const long = Array.from({ length: 40 }, (_, i) =>
      word(`palabra${i}`, 10 + i * 0.3, 10.3 + i * 0.3),
    );
    const p = plan();
    const cues = clipCues(long, p.clips[0]!, p.rate);
    expect(cues.length).toBeGreaterThan(3);
    for (const cue of cues) {
      expect(cue.lines.length).toBeLessThanOrEqual(2);
      for (const line of cue.lines) expect(line.length).toBeLessThanOrEqual(42);
    }
  });
});

describe('CSV', () => {
  it('BOM, punto y coma, comillas y protección contra fórmulas', () => {
    expect(csvCell('=SUMA(A1)')).toBe("'=SUMA(A1)");
    expect(csvCell('-3')).toBe("'-3");
    expect(csvCell('dice "hola"; chau')).toBe('"dice ""hola""; chau"');
    const p = plan();
    const csv = buildCsv(p.clips, {
      n: 'n',
      title: 'título',
      start: 'inicio',
      end: 'fin',
      duration: 'duración',
      score: 'puntaje',
      file: 'archivo',
      hook: 'gancho',
    });
    expect(csv.startsWith('\uFEFFn;título;inicio;fin;duración;puntaje;archivo;gancho\r\n')).toBe(
      true,
    );
    expect(csv).toContain(
      '1;¿Por qué la luz?;00:00:10.000;00:00:25.500;00:00:15.500;72;mi-charla_01_por-que-la-luz;\r\n',
    );
  });
});

describe('cola', () => {
  it('ordena primero por lugar asignado y después por inicio; solo las elegidas', () => {
    const list = [
      idea('x', 50, 60),
      idea('y', 10, 20),
      idea('z', 30, 40, { exportOrder: 0 }),
      idea('w', 5, 8, { status: 'new' }),
    ];
    expect(exportQueue(list).map((i) => i.id)).toEqual(['z', 'y', 'x']);
  });

  it('mueve elementos y suma la duración', () => {
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, 9)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a'], 5, 0)).toEqual(['a']);
    expect(queueDuration(ideas)).toBeCloseTo(15.5 + 14.8, 6);
  });

  it('usa la tasa detectada si se reconoce y la elegida si la hay', () => {
    const base = { kind: 'video' as const, fileName: 'a.mp4', size: 1, duration: 10 };
    expect(chosenFrameRate({ source: { ...base, fps: 29.96 } })).toEqual({
      fps: 29.97,
      detected: 29.97,
    });
    expect(chosenFrameRate({ source: { ...base, fps: 27.3 } })).toEqual({
      fps: null,
      detected: null,
    });
    const exportSettings = { ...DEFAULT_EXPORT_SETTINGS, fps: 25 as const };
    expect(chosenFrameRate({ source: { ...base, fps: 30 }, exportSettings }).fps).toBe(25);
  });
});

describe('paquete', () => {
  const headers = {
    n: 'n',
    title: 't',
    start: 's',
    end: 'e',
    duration: 'd',
    score: 'p',
    file: 'f',
    hook: 'h',
  };
  const all = new Set<ExportFormat>(['fcp7xml', 'edl', 'srt', 'vtt', 'json', 'csv']);

  it('arma los archivos con nombres únicos y sin subtítulos si no hay transcripción', async () => {
    const p = plan();
    const files = buildBundle({
      plan: p,
      formats: all,
      source,
      words,
      projectJson: { format: 'tijo-project' },
      csvHeaders: headers,
      readme: 'Guía',
      baseName: 'mi-charla',
    });
    // El clip 2 no tiene palabras en su tramo: no lleva subtítulos.
    expect(files.map((f) => f.path)).toEqual([
      'linea-de-tiempo/mi-charla.xml',
      'linea-de-tiempo/mi-charla.edl',
      'subtitulos/mi-charla_01_por-que-la-luz.srt',
      'subtitulos/mi-charla_01_por-que-la-luz.vtt',
      'subtitulos/mi-charla_secuencia.srt',
      'mi-charla.tijo.json',
      'mi-charla.csv',
      'LEEME.txt',
    ]);
    const zip = await zipFiles(files);
    expect([zip[0], zip[1]]).toEqual([0x50, 0x4b]); // "PK"

    const none = buildBundle({
      plan: p,
      formats: new Set<ExportFormat>(['srt']),
      source,
      words: [],
      csvHeaders: headers,
      readme: 'Guía',
      baseName: 'x',
    });
    expect(none).toEqual([]);
  });
});
