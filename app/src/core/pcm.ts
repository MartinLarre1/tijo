// Conversión entre audio en coma flotante (-1 a 1) y enteros de 16 bits. Whisper trabaja con coma flotante;
// para GUARDAR el audio ocupa la mitad con enteros de 16 bits (una hora a 16 kHz mono son ~115 MB).

export function floatToInt16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const value = input[i] ?? 0;
    const clamped = value < -1 ? -1 : value > 1 ? 1 : value;
    out[i] = Math.round(clamped < 0 ? clamped * 32768 : clamped * 32767);
  }
  return out;
}

export function int16ToFloat(input: Int16Array): Float32Array {
  const out = new Float32Array(input.length);
  for (let i = 0; i < input.length; i += 1) out[i] = (input[i] ?? 0) / 32768;
  return out;
}

/** Promedia varios canales en uno solo (todos con la misma longitud). */
export function mixToMono(channels: readonly Float32Array[]): Float32Array {
  const first = channels[0];
  if (!first) return new Float32Array(0);
  if (channels.length === 1) return first;
  const out = new Float32Array(first.length);
  for (const channel of channels) {
    for (let i = 0; i < out.length; i += 1) out[i] = (out[i] ?? 0) + (channel[i] ?? 0);
  }
  const scale = 1 / channels.length;
  for (let i = 0; i < out.length; i += 1) out[i] = (out[i] ?? 0) * scale;
  return out;
}
