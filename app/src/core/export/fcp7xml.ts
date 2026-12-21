// XML de Final Cut Pro 7 (XMEML versión 4), para Premiere Pro y DaVinci Resolve. Puro. Un archivo por secuencia.
//
// Según la documentación de Apple (Final Cut Pro XML Interchange Format, archivo de developer.apple.com):
// - `<rate>` = `<timebase>` entero + `<ntsc>`; con NTSC la tasa real es timebase × 1000/1001.
// - `<in>`/`<out>` son cuadros del archivo de origen y `<start>`/`<end>`, cuadros de la secuencia. `start` e `in`
//   cuentan desde 0 y `end`/`out` desde 1: la salida es exclusiva, así que `end - start == out - in`.
// - `<pathurl>` empieza por `file://localhost/`. El navegador no conoce la carpeta del video: solo va el nombre, y
//   el editor pide reconectar el medio (la guía de importación explica cómo).
// - El `<file>` se describe entero la primera vez y después se nombra solo por su id, como en los ejemplos de Apple.
// - El audio y el video de un mismo clip se enlazan con `<link>` + `<linkclipref>`; cada clipitem tiene un id único.
//
// El encuadre va como filtro "Basic Motion" (escala y centro) y es un MEJOR ESFUERZO: Apple no documenta las
// unidades de "center" (sus ejemplos usan fracciones pequeñas). Ver `basicMotion`.

import { cropRect, type Size } from '../crop';
import { framesPerSecond, framesToTimecode, type Rate } from '../timecode';
import type { ClipEdits, SourceKind } from '../types';
import type { ExportPlan, PlannedSequence, SequenceItem } from './plan';

/** Tamaño que se supone cuando no se conoce (proyecto creado solo con una transcripción). */
export const ASSUMED_SOURCE_SIZE: Size = { width: 1920, height: 1080 };
const SAMPLE_RATE = 48000;

export type XmlSource = {
  fileName: string;
  kind: SourceKind;
  /** Duración del archivo en segundos. */
  duration: number;
  width?: number;
  height?: number;
};

const escape = (text: string) =>
  text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** `file://localhost/` + el nombre con los caracteres que no son de URL escapados (RFC 3986). */
export const pathUrl = (fileName: string) =>
  `file://localhost/${encodeURIComponent(fileName).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  )}`;

const round = (value: number, digits: number) => {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
};

/**
 * Escala (100 = tamaño original del video) y centro del filtro Basic Motion para que el video llene la secuencia como
 * en la vista previa del editor. NO VERIFICADO en un editor real: el centro se expresa como desplazamiento del centro
 * de la imagen respecto al de la secuencia, en fracción del ancho (horiz) y del alto (vert), positivo hacia la
 * derecha y hacia abajo. "Contener" se reduce a que entre entero, sin el fondo desenfocado.
 */
export function basicMotion(
  source: Size,
  crop: ClipEdits['crop'],
  sequence: Size & { ratio: ClipEdits['crop']['ratio'] },
): { scale: number; horiz: number; vert: number } {
  if (crop.mode === 'contain') {
    const scale = Math.min(sequence.width / source.width, sequence.height / source.height);
    return { scale: round(scale * 100, 3), horiz: 0, vert: 0 };
  }
  const rect = cropRect(source, { ...crop, ratio: sequence.ratio });
  const scale = sequence.width / rect.width;
  const dx = (source.width / 2 - (rect.x + rect.width / 2)) * scale;
  const dy = (source.height / 2 - (rect.y + rect.height / 2)) * scale;
  return {
    scale: round(scale * 100, 3),
    horiz: round(dx / sequence.width, 6),
    vert: round(dy / sequence.height, 6),
  };
}

const rateXml = (rate: Rate, pad: string) =>
  [
    `${pad}<rate>`,
    `${pad}  <timebase>${rate.timebase}</timebase>`,
    `${pad}  <ntsc>${rate.ntsc ? 'TRUE' : 'FALSE'}</ntsc>`,
    `${pad}</rate>`,
  ].join('\n');

export function buildFcp7Xml(
  plan: ExportPlan,
  sequence: PlannedSequence,
  source: XmlSource,
): string {
  const { rate } = plan;
  const fileFrames = Math.max(1, Math.round(source.duration * framesPerSecond(rate)));
  const hasVideo = source.kind !== 'audio';
  const size: Size =
    source.width && source.height
      ? { width: source.width, height: source.height }
      : ASSUMED_SOURCE_SIZE;
  let fileWritten = false;

  const file = (pad: string): string => {
    if (fileWritten) return `${pad}<file id="file-1"/>`;
    fileWritten = true;
    const video = hasVideo
      ? [
          `${pad}    <video>`,
          `${pad}      <samplecharacteristics>`,
          rateXml(rate, `${pad}        `),
          `${pad}        <width>${size.width}</width>`,
          `${pad}        <height>${size.height}</height>`,
          `${pad}        <pixelaspectratio>square</pixelaspectratio>`,
          `${pad}      </samplecharacteristics>`,
          `${pad}    </video>`,
        ]
      : [];
    return [
      `${pad}<file id="file-1">`,
      `${pad}  <name>${escape(source.fileName)}</name>`,
      `${pad}  <pathurl>${escape(pathUrl(source.fileName))}</pathurl>`,
      rateXml(rate, `${pad}  `),
      `${pad}  <duration>${fileFrames}</duration>`,
      `${pad}  <timecode>`,
      rateXml(rate, `${pad}    `),
      `${pad}    <string>00:00:00:00</string>`,
      `${pad}    <frame>0</frame>`,
      `${pad}    <displayformat>NDF</displayformat>`,
      `${pad}  </timecode>`,
      `${pad}  <media>`,
      ...video,
      `${pad}    <audio>`,
      `${pad}      <samplecharacteristics>`,
      `${pad}        <depth>16</depth>`,
      `${pad}        <samplerate>${SAMPLE_RATE}</samplerate>`,
      `${pad}      </samplecharacteristics>`,
      `${pad}      <channelcount>2</channelcount>`,
      `${pad}    </audio>`,
      `${pad}  </media>`,
      `${pad}</file>`,
    ].join('\n');
  };

  const videoId = (n: number) => `clipitem-${n}-v`;
  const audioId = (n: number) => `clipitem-${n}-a`;
  const link = (id: string, mediatype: 'video' | 'audio', index: number, pad: string) => [
    `${pad}<link>`,
    `${pad}  <linkclipref>${id}</linkclipref>`,
    `${pad}  <mediatype>${mediatype}</mediatype>`,
    `${pad}  <trackindex>1</trackindex>`,
    `${pad}  <clipindex>${index}</clipindex>`,
    ...(mediatype === 'audio' ? [`${pad}  <groupindex>1</groupindex>`] : []),
    `${pad}</link>`,
  ];

  const clipitem = (kind: 'video' | 'audio', item: SequenceItem, index: number) => {
    const pad = '            ';
    const { clip } = item;
    const motion = kind === 'video' ? basicMotion(size, clip.edits.crop, sequence) : null;
    return [
      `          <clipitem id="${kind === 'video' ? videoId(clip.n) : audioId(clip.n)}">`,
      `${pad}<name>${escape(clip.idea.title)}</name>`,
      `${pad}<enabled>TRUE</enabled>`,
      `${pad}<duration>${fileFrames}</duration>`,
      rateXml(rate, pad),
      `${pad}<start>${item.recIn}</start>`,
      `${pad}<end>${item.recOut}</end>`,
      `${pad}<in>${clip.srcIn}</in>`,
      `${pad}<out>${clip.srcOut}</out>`,
      file(pad),
      ...(kind === 'audio'
        ? [
            `${pad}<sourcetrack>`,
            `${pad}  <mediatype>audio</mediatype>`,
            `${pad}  <trackindex>1</trackindex>`,
            `${pad}</sourcetrack>`,
          ]
        : []),
      ...(motion
        ? [
            `${pad}<filter>`,
            `${pad}  <effect>`,
            `${pad}    <name>Basic Motion</name>`,
            `${pad}    <effectid>basic</effectid>`,
            `${pad}    <effectcategory>motion</effectcategory>`,
            `${pad}    <effecttype>motion</effecttype>`,
            `${pad}    <mediatype>video</mediatype>`,
            `${pad}    <parameter>`,
            `${pad}      <parameterid>scale</parameterid>`,
            `${pad}      <name>Scale</name>`,
            `${pad}      <valuemin>0</valuemin>`,
            `${pad}      <valuemax>1000</valuemax>`,
            `${pad}      <value>${motion.scale}</value>`,
            `${pad}    </parameter>`,
            `${pad}    <parameter>`,
            `${pad}      <parameterid>center</parameterid>`,
            `${pad}      <name>Center</name>`,
            `${pad}      <value>`,
            `${pad}        <horiz>${motion.horiz}</horiz>`,
            `${pad}        <vert>${motion.vert}</vert>`,
            `${pad}      </value>`,
            `${pad}    </parameter>`,
            `${pad}  </effect>`,
            `${pad}</filter>`,
          ]
        : []),
      ...(hasVideo ? link(videoId(clip.n), 'video', index, pad) : []),
      ...link(audioId(clip.n), 'audio', index, pad),
      '          </clipitem>',
    ].join('\n');
  };

  const items = sequence.items;
  const videoTrack = hasVideo
    ? [
        '      <video>',
        '        <format>',
        '          <samplecharacteristics>',
        rateXml(rate, '            '),
        `            <width>${sequence.width}</width>`,
        `            <height>${sequence.height}</height>`,
        '            <anamorphic>FALSE</anamorphic>',
        '            <pixelaspectratio>square</pixelaspectratio>',
        '            <fielddominance>none</fielddominance>',
        '          </samplecharacteristics>',
        '        </format>',
        '        <track>',
        ...items.map((item, i) => clipitem('video', item, i + 1)),
        '        </track>',
        '      </video>',
      ]
    : [];
  const audioTrack = [
    '      <audio>',
    '        <format>',
    '          <samplecharacteristics>',
    '            <depth>16</depth>',
    `            <samplerate>${SAMPLE_RATE}</samplerate>`,
    '          </samplecharacteristics>',
    '        </format>',
    '        <track>',
    ...items.map((item, i) => clipitem('audio', item, i + 1)),
    '        </track>',
    '      </audio>',
  ];

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE xmeml>',
    '<xmeml version="4">',
    '  <sequence id="sequence-1">',
    `    <name>${escape(`Tijo - ${sequence.name}`)}</name>`,
    `    <duration>${sequence.duration}</duration>`,
    rateXml(rate, '    '),
    '    <timecode>',
    rateXml(rate, '      '),
    `      <string>${framesToTimecode(rate.timebase * 3600, rate)}</string>`,
    `      <frame>${rate.timebase * 3600}</frame>`,
    '      <displayformat>NDF</displayformat>',
    '    </timecode>',
    '    <media>',
    ...videoTrack,
    ...audioTrack,
    '    </media>',
    '  </sequence>',
    '</xmeml>',
    '',
  ].join('\n');
}
