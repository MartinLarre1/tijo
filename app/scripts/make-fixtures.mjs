// Genera los fixtures de transcripción de `tests/fixtures/` a partir de un guion SINTÉTICO escrito para
// este proyecto (no hay material con derechos de autor). Es determinista: la misma salida cada vez.
//
// Uso:  node scripts/make-fixtures.mjs
//   transcript-3min.json  transcripción con tiempos por palabra (~3 min, español)
//   realistic.srt         el mismo contenido como SRT, con las rarezas de formato típicas
//   quirks.vtt            un VTT corto con rarezas (NOTE, STYLE, etiquetas, horas opcionales, subtítulos rodantes)
// (transcript-30s.srt está escrito a mano y encaja con el video de prueba de 30 s)

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures');
mkdirSync(outDir, { recursive: true });

// Guion: tres temas (audio, luz y guion) con ganchos, cifras, muletillas, arranques a media idea,
// referencias a lo dicho antes y conclusiones, para que el puntaje tenga algo que distinguir.
const SENTENCES = [
  '¿Sabes cuál es el error más común al montar un estudio en casa?',
  'La mayoría de la gente gasta más de mil dólares en una cámara y se olvida del audio.',
  'Y el audio es lo primero que la audiencia nota cuando algo suena mal.',
  'Te lo digo por experiencia, porque yo cometí ese error durante dos años.',
  'Eh, o sea, grababa con el micrófono de la laptop y me preguntaba por qué nadie se quedaba hasta el final.',
  'Un micrófono decente cuesta unos cuarenta dólares y cambia todo.',
  'Aquí van tres cosas que puedes hacer hoy mismo sin gastar casi nada.',
  'Primero, graba siempre en un cuarto con alfombra o cortinas, porque el eco arruina cualquier voz.',
  'Segundo, acerca el micrófono a diez centímetros de tu boca.',
  'Tercero, haz una prueba de treinta segundos antes de cada grabación.',
  'Eso solo te ahorra horas de edición después.',
  'Ahora hablemos de la luz.',
  'Pero aquí viene lo curioso: la luz natural de una ventana le gana a casi cualquier equipo barato.',
  'Colócate de frente a la ventana, nunca de espaldas, y listo.',
  'Como te decía antes, esto no cuesta nada y se nota muchísimo.',
  'Entonces, ¿qué pasa con el fondo?',
  'Mucha gente llena la pared de luces de colores y termina distrayendo al espectador.',
  'Mi consejo es simple: menos objetos, más intención.',
  'Una planta, una lámpara cálida y un estante ordenado bastan.',
  'Bueno, eh, déjame contarte lo que me pasó el año pasado.',
  'Grabé un video completo, de cuarenta y cinco minutos, con una luz que parpadeaba.',
  'Al editarlo me di cuenta de que no podía usar ni un solo minuto.',
  'Perdí un fin de semana entero por no revisar una lámpara.',
  'Desde entonces reviso tres cosas antes de pulsar el botón rojo: luz, sonido y encuadre.',
  'Esa lista de tres me ha salvado más de veinte videos.',
  'Y ya que hablamos de errores, el siguiente es el que más me cuesta admitir.',
  'Durante meses publiqué sin un guion, solo improvisando.',
  'El resultado era un video largo, lleno de pausas y de frases a medias.',
  'O sea, la gente se aburría y se iba antes del minuto uno.',
  'Un guion corto de cinco puntos lo cambió todo.',
  'Los videos pasaron de cuatrocientas visitas a más de cuatro mil en dos meses.',
  'No hizo falta un equipo nuevo, solo ordenar las ideas.',
  'Eso me lleva a lo más importante de toda esta conversación.',
  'Tu equipo importa mucho menos que tu preparación.',
  'Prepara el audio, cuida la luz y escribe cinco puntos antes de grabar.',
  'Si haces solo eso, ya estás por delante de la mayoría.',
  'Porque, al final, nadie recuerda la cámara que usaste.',
  'La gente recuerda si le sirvió lo que dijiste.',
  'Así que empieza hoy con lo que tienes.',
  'Compra el micrófono, ordena tu cuarto y graba tu primer video esta semana.',
  'Recuerda: la constancia le gana a la perfección.',
  'Gracias por escuchar y nos vemos en el próximo.',
];

// Pausas largas (segundos) ANTES de la oración con ese índice, y una pausa dentro de una oración.
const PAUSE_BEFORE = { 11: 2.2, 19: 1.8 };
const MID_PAUSE = { 28: { afterWord: 1, gap: 1.7 } };

// Generador pseudoaleatorio con semilla: el resultado no cambia entre ejecuciones.
function rng(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = rng(42);
const round3 = (n) => Math.round(n * 1000) / 1000;

const segments = [];
let clock = 0.6;
SENTENCES.forEach((sentence, index) => {
  clock += PAUSE_BEFORE[index] ?? 0.35 + random() * 0.25;
  const tokens = sentence.split(' ');
  const words = [];
  tokens.forEach((token, w) => {
    const start = clock;
    clock += 0.12 + 0.045 * token.length;
    words.push({ text: token, start: round3(start), end: round3(clock) });
    clock += /[,:;]$/.test(token) ? 0.15 : 0.05 + random() * 0.04;
    if (MID_PAUSE[index]?.afterWord === w) clock += MID_PAUSE[index].gap;
  });
  const first = words[0];
  const last = words[words.length - 1];
  segments.push({ id: `s${index + 1}`, start: first.start, end: last.end, text: sentence, words });
});

const transcript = {
  language: 'es',
  duration: segments[segments.length - 1].end,
  segments,
  provider: 'fixture',
  createdAt: '2026-01-01T00:00:00.000Z',
};
writeFileSync(join(outDir, 'transcript-3min.json'), `${JSON.stringify(transcript, null, 2)}\n`);

// ---------- SRT con rarezas ----------
const pad = (n, size = 2) => String(n).padStart(size, '0');
function srtTime(seconds, { dot = false, shortMs = false } = {}) {
  // `shortMs`: milisegundos de un solo dígito ("00:00:36,4"), con el tiempo redondeado a décimas.
  const total = shortMs ? Math.round(seconds * 10) * 100 : Math.round(seconds * 1000);
  const ms = total % 1000;
  const s = Math.floor(total / 1000) % 60;
  const m = Math.floor(total / 60000) % 60;
  const h = Math.floor(total / 3600000);
  const msText = shortMs ? String(ms / 100) : pad(ms, 3);
  return `${pad(h)}:${pad(m)}:${pad(s)}${dot ? '.' : ','}${msText}`;
}

// Cues de hasta 8 palabras que no cruzan una oración.
const cues = [];
for (const segment of segments) {
  for (let i = 0; i < segment.words.length; i += 8) {
    const chunk = segment.words.slice(i, i + 8);
    cues.push({
      start: chunk[0].start,
      end: chunk[chunk.length - 1].end,
      text: chunk.map((w) => w.text).join(' '),
    });
  }
}

const blocks = cues.map((cue, index) => {
  const n = index + 1;
  let text = cue.text;
  const half = Math.ceil(text.split(' ').length / 2);
  if (text.split(' ').length > 5)
    text = `${text.split(' ').slice(0, half).join(' ')}\n${text.split(' ').slice(half).join(' ')}`;
  const time = (value) => srtTime(value, { dot: n === 20, shortMs: n === 14 });
  const head = n === 27 ? '' : `${n}\n`; // a un cue le falta el número
  if (n === 5) text = `<i>${text}</i>`;
  if (n === 33) text = `{\\an8}${text}`;
  // Espacio duro codificado: al decodificarlo el texto queda idéntico al del guion.
  if (n === 12) text = text.replace(' ', '&nbsp;');
  return `${head}${time(cue.start)} --> ${time(cue.end)}\n${text}`;
});
// Rarezas globales: BOM, saltos de Windows, líneas en blanco de más antes de algunos cues, espacios al final.
const body = blocks.map((block, i) => (i === 8 || i === 30 ? `\n${block}` : block)).join('\n\n');
writeFileSync(
  join(outDir, 'realistic.srt'),
  `\uFEFF${`${body}\n\n`.replaceAll('\n', '\r\n').replace('Hola', 'Hola ')}`,
);

// ---------- VTT con rarezas ----------
function vttTime(seconds, withHours) {
  const total = Math.round(seconds * 1000);
  const ms = pad(total % 1000, 3);
  const s = pad(Math.floor(total / 1000) % 60);
  const m = pad(Math.floor(total / 60000) % 60);
  const h = Math.floor(total / 3600000);
  return withHours || h > 0 ? `${pad(h)}:${m}:${s}.${ms}` : `${m}:${s}.${ms}`;
}
const first = cues.slice(0, 6);
const vtt = [
  'WEBVTT - Fixture de rarezas',
  '',
  'NOTE',
  'Este bloque es un comentario y no debe aparecer en la transcripción.',
  '',
  'STYLE',
  '::cue { color: yellow }',
  '',
  `intro\n${vttTime(first[0].start)} --> ${vttTime(first[0].end)} align:start position:0%\n<v Ana>${first[0].text}</v>`,
  '',
  `2\n${vttTime(first[1].start)} --> ${vttTime(first[1].end, true)}\n<c.highlight>${first[1].text}</c>`,
  '',
  `${vttTime(first[2].start)} --> ${vttTime(first[2].end)}\n${first[2].text.split(' ').slice(0, 3).join(' ')} <00:00:03.000>${first[2].text.split(' ').slice(3).join(' ')}`,
  '',
  // Subtítulos "rodantes": cada cue repite la línea anterior y añade una nueva.
  `${vttTime(10)} --> ${vttTime(12.5)}\nPrimera línea del rodante`,
  '',
  `${vttTime(12)} --> ${vttTime(15)}\nPrimera línea del rodante\nSegunda línea nueva`,
  '',
  `${vttTime(14.8)} --> ${vttTime(17)}\nSegunda línea nueva\nTercera línea final`,
  '',
  `${vttTime(18)} --> ${vttTime(18)}\nCue sin duración que se debe corregir`,
  '',
  `${vttTime(20)} --> ${vttTime(22)}\n[Música]`,
  '',
].join('\r\n');
writeFileSync(join(outDir, 'quirks.vtt'), vtt);

console.log(
  `transcript-3min.json: ${segments.length} segmentos, ${transcript.duration.toFixed(1)} s`,
);
console.log(`realistic.srt: ${cues.length} cues`);
console.log('quirks.vtt: generado');
