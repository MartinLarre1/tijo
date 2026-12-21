// Genera videos de prueba con VOZ SINTETIZADA (las voces de Windows) y el texto que dicen, para medir la
// transcripción local con una verdad conocida: errores de palabras y error de los tiempos por palabra.
// Se guardan en `samples/`. Solo Windows (usa SAPI) y necesita ffmpeg en el PATH.
//
// Uso:  node scripts/make-speech-sample.mjs [--force]
//   samples/speech-60s.mp4   + speech-60s.truth.json    (~1 min, voz Sabina, es-MX)
//   samples/speech-5min.mp4  + speech-5min.truth.json   (~5 min, dos voces: Sabina y Helena, es-ES)
//   samples/speech-en-60s.mp4 + speech-en-60s.truth.json (~1 min en INGLÉS, voz Zira, en-US)
//
// Un archivo `.truth.json` tiene: { language, duration, text, words: [{ text, start }] } con los tiempos
// REALES de la síntesis (el motor avisa cuándo empieza cada palabra), no estimados.
//
// OJO: la voz sintética es mucho más limpia que una persona real. Los errores medidos aquí son una cota
// optimista de lo que verás con tu voz, tu micrófono y tu habitación.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const samples = join(appDir, '..', 'samples');
const force = process.argv.includes('--force');

if (process.platform !== 'win32') {
  console.warn('Este script usa las voces de Windows (SAPI): no se generan muestras con voz.');
  process.exit(0);
}
const ffmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
if (ffmpeg.error || ffmpeg.status !== 0) {
  console.warn('ffmpeg no está disponible en el PATH: no se generan muestras con voz.');
  process.exit(0);
}

const SABINA = 'Microsoft Sabina Desktop';
const HELENA = 'Microsoft Helena Desktop';
const ZIRA = 'Microsoft Zira Desktop';

// Un guion en inglés (mismo tema y estilo, con muletillas) para comprobar que el idioma lo detecta el modelo.
const ENGLISH_SCRIPT = `Do you know the most common mistake when building a home studio? Most people spend over a thousand dollars on a camera and forget about the audio. And audio is the first thing the audience notices when something sounds wrong. I know this from experience, because I made that mistake for two years. Um, I was recording with my laptop microphone and wondering why nobody stayed until the end. A decent microphone costs about forty dollars and changes everything. Here are three things you can do today without spending almost anything. First, always record in a room with a carpet or curtains, because bare walls create echo. Second, put the microphone close to your mouth, about a hand's width away. Third, record ten seconds of silence at the start, so you can clean the background noise later. That is all it takes. Fix your audio first, and then think about the camera and the lights.`;
const WAV_RATE = 16000;

// El guion es el de la transcripción de ejemplo de 3 minutos (con sus muletillas), así es texto conocido.
const fixture = JSON.parse(
  readFileSync(join(appDir, 'tests', 'fixtures', 'transcript-3min.json'), 'utf8'),
);
const sentences = fixture.segments
  .map((segment) => segment.text.trim())
  .join(' ')
  .split(/(?<=[.?!])\s+/);

/** Las primeras oraciones que suman al menos `minWords` palabras. */
function firstWords(minWords) {
  const picked = [];
  let count = 0;
  for (const sentence of sentences) {
    if (count >= minWords) break;
    picked.push(sentence);
    count += sentence.split(/\s+/).length;
  }
  return picked.join(' ');
}

const SAMPLES = [
  {
    name: 'speech-en-60s',
    language: 'en',
    parts: [{ voice: ZIRA, text: ENGLISH_SCRIPT }],
  },
  {
    name: 'speech-60s',
    parts: [{ voice: SABINA, text: firstWords(150) }],
  },
  {
    name: 'speech-5min',
    parts: [
      { voice: SABINA, text: sentences.join(' ') },
      { silence: 2 },
      { voice: HELENA, text: firstWords(330) },
    ],
  },
];

/** Datos PCM de un WAV (busca el bloque "data": no asume que la cabecera mida 44 bytes). */
function readWavPcm(buffer) {
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    if (id === 'data') {
      const end = Math.min(buffer.length, offset + 8 + size);
      return buffer.subarray(offset + 8, end);
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error('WAV sin bloque de datos');
}

function wavFrom(pcm) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(WAV_RATE, 24);
  header.writeUInt32LE(WAV_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function speak(voice, text, workDir, label) {
  const textFile = join(workDir, `${label}.txt`);
  const wavFile = join(workDir, `${label}.wav`);
  const eventsFile = join(workDir, `${label}.events.txt`);
  writeFileSync(textFile, text, 'utf8');
  const run = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      join(appDir, 'scripts', 'speak.ps1'),
      '-VoiceName',
      voice,
      '-TextFile',
      textFile,
      '-WavOut',
      wavFile,
      '-EventsOut',
      eventsFile,
    ],
    { encoding: 'utf8' },
  );
  if (run.status !== 0) {
    throw new Error(`No se pudo sintetizar con "${voice}": ${run.stderr || run.stdout}`);
  }
  const pcm = readWavPcm(readFileSync(wavFile));
  const words = readFileSync(eventsFile, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [seconds, ...rest] = line.split('\t');
      return { text: rest.join('\t'), start: Number(seconds) };
    });
  return { pcm, words };
}

mkdirSync(samples, { recursive: true });

for (const sample of SAMPLES) {
  const output = join(samples, `${sample.name}.mp4`);
  if (existsSync(output) && !force) {
    console.log(`Ya existe: ${output}`);
    continue;
  }
  const workDir = mkdtempSync(join(tmpdir(), 'tijo-speech-'));
  try {
    const chunks = [];
    const words = [];
    const spoken = [];
    let seconds = 0;
    sample.parts.forEach((part, index) => {
      if (part.silence) {
        const silent = Buffer.alloc(Math.round(part.silence * WAV_RATE) * 2);
        chunks.push(silent);
        seconds += part.silence;
        return;
      }
      const { pcm, words: partWords } = speak(part.voice, part.text, workDir, `p${index}`);
      for (const word of partWords) words.push({ text: word.text, start: seconds + word.start });
      chunks.push(pcm);
      seconds += pcm.length / 2 / WAV_RATE;
      spoken.push(part.text);
    });

    const wavFile = join(workDir, 'all.wav');
    writeFileSync(wavFile, wavFrom(Buffer.concat(chunks)));

    // Un video de verdad: imagen negra pequeña + audio AAC estéreo a 48 kHz (lo típico de un MP4 real).
    const mux = spawnSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=320x180:r=10',
        '-i',
        wavFile,
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '35',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-shortest',
        output,
      ],
      { stdio: 'inherit' },
    );
    if (mux.status !== 0) throw new Error('ffmpeg falló al crear el video.');

    const truth = {
      language: sample.language ?? 'es',
      duration: Number(seconds.toFixed(3)),
      text: spoken.join(' '),
      words: words.map((word) => ({ text: word.text, start: Number(word.start.toFixed(3)) })),
    };
    writeFileSync(join(samples, `${sample.name}.truth.json`), JSON.stringify(truth, null, 2));
    console.log(
      `Generado: ${output} (${truth.duration.toFixed(1)} s, ${truth.words.length} palabras con tiempo)`,
    );
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}
