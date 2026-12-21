// Energía del audio: cuánto "suena" cada tramo del video, para el criterio `energy` del puntaje ("picos de volumen relativos al video").
//
// Se mide mientras se extrae el audio: el RMS de cada 0,1 s en decibelios (dBFS). Lo que se guarda es esa curva,
// que es pequeña (una hora son 36.000 números). El puntaje de un clip es el PERCENTIL de su sonoridad entre todos
// los tramos de igual duración del mismo video; así un video grabado bajito y otro grabado fuerte se comparan igual.

/** Cada cuántos segundos hay un valor de energía. */
export const ENERGY_STEP_SECONDS = 0.1;
/** Valor de un tramo en silencio digital. */
export const SILENCE_DB = -100;

export type EnergyTrack = {
  stepSeconds: number;
  /** RMS de cada tramo de `stepSeconds`, en dBFS (0 = volumen máximo; -100 = silencio). */
  db: Float32Array;
};

/** RMS en dBFS de cada tramo de `stepSeconds` de `pcm` (audio mono en coma flotante). */
export function energyFrames(
  pcm: Float32Array,
  sampleRate: number,
  stepSeconds: number = ENERGY_STEP_SECONDS,
): Float32Array {
  const frameLength = Math.max(1, Math.round(sampleRate * stepSeconds));
  const count = Math.ceil(pcm.length / frameLength);
  const out = new Float32Array(count);
  for (let frame = 0; frame < count; frame += 1) {
    const from = frame * frameLength;
    const to = Math.min(pcm.length, from + frameLength);
    let sum = 0;
    for (let i = from; i < to; i += 1) {
      const sample = pcm[i] ?? 0;
      sum += sample * sample;
    }
    const rms = Math.sqrt(sum / (to - from));
    out[frame] = rms > 1e-5 ? Math.max(SILENCE_DB, 20 * Math.log10(rms)) : SILENCE_DB;
  }
  return out;
}

/** Valor de `sorted` (ordenado de menor a mayor) en el percentil `p` (0 a 1). */
function percentileOfSorted(sorted: Float32Array, p: number): number {
  if (sorted.length === 0) return SILENCE_DB;
  const position = p * (sorted.length - 1);
  const low = Math.floor(position);
  const high = Math.ceil(position);
  const lowValue = sorted[low] ?? SILENCE_DB;
  const highValue = sorted[high] ?? lowValue;
  return lowValue + (highValue - lowValue) * (position - low);
}

const sortedCopy = (values: Float32Array) => Float32Array.from(values).sort();

/** Cuántos valores de `sorted` son menores que `value` (o menores o iguales, con `orEqual`). Búsqueda binaria. */
function countBelow(sorted: Float32Array, value: number, orEqual: boolean): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const current = sorted[middle] ?? 0;
    if (orEqual ? current <= value : current < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Pico "típico" de un tramo: el percentil 75 (ignora las pausas, que no cuentan como volumen bajo). */
const LOUDNESS_PERCENTILE = 0.75;

/** Sonoridad de un tramo (percentil 75 de sus valores en dB), o `null` si no hay datos en ese rango. */
export function windowLoudness(track: EnergyTrack, start: number, end: number): number | null {
  const from = Math.max(0, Math.floor(start / track.stepSeconds));
  const to = Math.min(track.db.length, Math.ceil(end / track.stepSeconds));
  if (to <= from) return null;
  return percentileOfSorted(sortedCopy(track.db.subarray(from, to)), LOUDNESS_PERCENTILE);
}

/** Con menos que esto no hay suficiente audio para comparar tramos entre sí. */
const MIN_TRACK_SECONDS = 20;
/** Si casi todo suena igual de fuerte (< 3 dB entre lo suave y lo fuerte), la energía no distingue nada. */
const MIN_SPREAD_DB = 3;
/** Las longitudes de clip se agrupan de 5 en 5 s para reutilizar la distribución de referencia. */
const LENGTH_BUCKET_SECONDS = 5;
const MAX_REFERENCE_SECONDS = 120;
/** Cada cuántos segundos empieza un tramo de referencia. */
const REFERENCE_HOP_SECONDS = 2.5;

/**
 * Crea la función `energy(start, end)` que usa `score.ts`: devuelve el percentil (0 a 1) de la sonoridad de ese
 * clip entre todos los tramos de igual duración del video (1 = de los más fuertes). `score.ts` toma desde 0,3
 * (un clip más fuerte que el 30% de los tramos empieza a sumar) hasta 0,8 (más fuerte que el 80%: puntaje completo).
 *
 * Devuelve `null` (sin energía; el puntaje reparte ese peso entre los demás criterios) si el audio es muy corto o
 * suena todo igual, y la función devuelve `null` para un clip fuera de la curva.
 */
export function makeEnergyScorer(
  track: EnergyTrack,
): ((start: number, end: number) => number | null) | null {
  if (track.db.length * track.stepSeconds < MIN_TRACK_SECONDS) return null;
  const overall = sortedCopy(track.db);
  const spread = percentileOfSorted(overall, 0.95) - percentileOfSorted(overall, 0.05);
  if (spread < MIN_SPREAD_DB) return null;

  const referenceByLength = new Map<number, Float32Array>();
  const referenceFor = (lengthSeconds: number): Float32Array => {
    const bucket = Math.max(
      1,
      Math.round(Math.min(lengthSeconds, MAX_REFERENCE_SECONDS) / LENGTH_BUCKET_SECONDS),
    );
    const cached = referenceByLength.get(bucket);
    if (cached) return cached;

    const windowSteps = Math.min(
      track.db.length,
      Math.round((bucket * LENGTH_BUCKET_SECONDS) / track.stepSeconds),
    );
    const hopSteps = Math.max(1, Math.round(REFERENCE_HOP_SECONDS / track.stepSeconds));
    const values: number[] = [];
    for (let from = 0; from + windowSteps <= track.db.length; from += hopSteps) {
      values.push(
        percentileOfSorted(
          sortedCopy(track.db.subarray(from, from + windowSteps)),
          LOUDNESS_PERCENTILE,
        ),
      );
    }
    const reference = Float32Array.from(values).sort();
    referenceByLength.set(bucket, reference);
    return reference;
  };

  return (start, end) => {
    const loudness = windowLoudness(track, start, end);
    if (loudness === null) return null;
    const reference = referenceFor(end - start);
    if (reference.length === 0) return null;
    // Posición del clip entre los tramos de referencia. Los empates cuentan por la mitad (rango medio): si
    // muchos tramos suenan exactamente igual que el clip, este no es ni "el más bajo" ni "el más alto".
    const below = countBelow(reference, loudness, false);
    const belowOrEqual = countBelow(reference, loudness, true);
    return (below + belowOrEqual) / 2 / reference.length;
  };
}

/** Por debajo de este volumen RMS (-60 dBFS) un tramo es silencio. */
const SILENT_RMS = 0.001;

/**
 * Hasta `count` tramos de `seconds` con más voz de un audio (sin pisarse entre sí), de más a menos fuerte. Sirven
 * para detectar el idioma con muestras representativas y no con el silencio o la música del principio. Los tramos
 * en silencio no se devuelven.
 */
export function loudestWindows(
  pcm: Float32Array,
  sampleRate: number,
  count = 1,
  seconds = 30,
  hopSeconds = 5,
): Float32Array[] {
  const length = Math.round(seconds * sampleRate);
  const rmsOf = (from: number, to: number) => {
    let sum = 0;
    for (let i = from; i < to; i += 1) sum += (pcm[i] ?? 0) ** 2;
    return to > from ? Math.sqrt(sum / (to - from)) : 0;
  };
  if (pcm.length <= length) return count > 0 && rmsOf(0, pcm.length) >= SILENT_RMS ? [pcm] : [];

  const hop = Math.max(1, Math.round(hopSeconds * sampleRate));
  const candidates: { from: number; rms: number }[] = [];
  for (let from = 0; from + length <= pcm.length; from += hop) {
    const rms = rmsOf(from, from + length);
    if (rms >= SILENT_RMS) candidates.push({ from, rms });
  }
  candidates.sort((a, b) => b.rms - a.rms);

  const chosen: number[] = [];
  for (const candidate of candidates) {
    if (chosen.length >= count) break;
    if (chosen.every((from) => Math.abs(from - candidate.from) >= length))
      chosen.push(candidate.from);
  }
  return chosen.map((from) => pcm.subarray(from, from + length));
}

/** El tramo de `seconds` con más voz, o `null` si todo es silencio. */
export function loudestWindow(
  pcm: Float32Array,
  sampleRate: number,
  seconds = 30,
  hopSeconds = 5,
): Float32Array | null {
  return loudestWindows(pcm, sampleRate, 1, seconds, hopSeconds)[0] ?? null;
}
