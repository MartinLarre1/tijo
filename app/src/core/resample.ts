// Remuestreo de audio mono con un filtro de "seno cardinal con ventana" (sinc de Blackman).
//
// Por qué existe: Whisper necesita 16 kHz y el audio de un video suele venir a 44,1 o 48 kHz. Los workers no
// tienen `OfflineAudioContext`, así que se hace aquí, sin DOM y probado. Al bajar la frecuencia se filtra antes
// lo que quedaría por encima de la nueva frecuencia de Nyquist (si no, se "pliega" y suena como ruido).

const ZERO_CROSSINGS = 12;

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

function sinc(x: number): number {
  if (x === 0) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

/** Ventana de Blackman en [-1, 1]. */
function blackman(x: number): number {
  return 0.42 + 0.5 * Math.cos(Math.PI * x) + 0.08 * Math.cos(2 * Math.PI * x);
}

/**
 * Pesos del filtro para una fase fraccionaria `frac` (0 <= frac < 1). Son `2 * half` pesos, para las muestras
 * de entrada `center - half + 1 ... center + half`. Se normalizan para que una señal constante pase igual.
 */
function phaseWeights(frac: number, half: number, cutoff: number): Float32Array {
  const weights = new Float32Array(2 * half);
  let sum = 0;
  for (let j = 0; j < 2 * half; j += 1) {
    const distance = j - half + 1 - frac;
    const weight = cutoff * sinc(cutoff * distance) * blackman(distance / half);
    weights[j] = weight;
    sum += weight;
  }
  for (let j = 0; j < weights.length; j += 1) weights[j] = (weights[j] ?? 0) / sum;
  return weights;
}

/** Cambia la frecuencia de muestreo de `input` de `inRate` a `outRate` (Hz). No modifica `input`. */
export function resample(input: Float32Array, inRate: number, outRate: number): Float32Array {
  if (!(inRate > 0) || !(outRate > 0)) throw new RangeError('Las frecuencias deben ser positivas');
  if (inRate === outRate) return input.slice();

  const divisor = gcd(Math.round(inRate), Math.round(outRate));
  const inStep = Math.round(inRate) / divisor; // muestras de entrada que avanza cada `outStep` salidas
  const outStep = Math.round(outRate) / divisor;
  const cutoff = Math.min(1, outRate / inRate);
  const half = Math.ceil(ZERO_CROSSINGS / cutoff);

  const outLength = Math.floor((input.length * outStep) / inStep);
  const out = new Float32Array(outLength);
  // Hay `outStep` fases distintas (160 para 44100 -> 16000, solo 1 para 48000 -> 16000): se calculan una vez.
  const weightsByPhase: (Float32Array | undefined)[] = new Array<Float32Array | undefined>(outStep);

  for (let n = 0; n < outLength; n += 1) {
    const exact = n * inStep; // posición en entrada, multiplicada por `outStep`
    const center = Math.floor(exact / outStep);
    const phase = exact - center * outStep;
    let weights = weightsByPhase[phase];
    if (!weights) {
      weights = phaseWeights(phase / outStep, half, cutoff);
      weightsByPhase[phase] = weights;
    }
    const first = center - half + 1;
    let acc = 0;
    if (first >= 0 && center + half < input.length) {
      for (let j = 0; j < weights.length; j += 1)
        acc += (input[first + j] ?? 0) * (weights[j] ?? 0);
    } else {
      // Bordes: las muestras que no existen cuentan como silencio.
      for (let j = 0; j < weights.length; j += 1) {
        const index = first + j;
        if (index >= 0 && index < input.length) acc += (input[index] ?? 0) * (weights[j] ?? 0);
      }
    }
    out[n] = acc;
  }
  return out;
}
