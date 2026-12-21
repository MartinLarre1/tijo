// Las etapas del procesamiento, cuánto pesa cada una en el progreso total y cómo se estima el tiempo
// que falta. Lógica pura: la pantalla solo la muestra.

export const PROCESSING_STAGES = [
  'read',
  'audio',
  'transcribe',
  'segment',
  'score',
  'done',
] as const;
export type ProcessingStage = (typeof PROCESSING_STAGES)[number];

/**
 * Cuánto del trabajo total es cada etapa. La transcripción es, de lejos, lo que más tarda (con `base` en la CPU,
 * ~2x tiempo real); leer el archivo y buscar frases son segundos. Las proporciones salen de mediciones reales
 * (5 min de audio: extraer 2 s, transcribir 158 s, ideas < 1 s).
 */
export const STAGE_WEIGHTS: Record<Exclude<ProcessingStage, 'done'>, number> = {
  read: 0.01,
  audio: 0.05,
  transcribe: 0.88,
  segment: 0.01,
  score: 0.05,
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Progreso total, de 0 a 1, a partir de la etapa actual y su avance interno. */
export function overallFraction(stage: ProcessingStage, fraction: number): number {
  if (stage === 'done') return 1;
  let before = 0;
  for (const name of PROCESSING_STAGES) {
    if (name === stage || name === 'done') break;
    before += STAGE_WEIGHTS[name];
  }
  return clamp01(before + STAGE_WEIGHTS[stage] * clamp01(fraction));
}

/** Qué le pasa a una etapa respecto a la actual: ya pasó, es esta, o falta. */
export type StageState = 'done' | 'current' | 'pending';

export function stageState(stage: ProcessingStage, current: ProcessingStage): StageState {
  if (current === 'done') return 'done';
  const order = PROCESSING_STAGES.indexOf(stage);
  const now = PROCESSING_STAGES.indexOf(current);
  return order < now ? 'done' : order === now ? 'current' : 'pending';
}

/** Con menos tiempo de transcripción que esto, la velocidad medida es demasiado ruidosa para estimar nada. */
const MIN_SECONDS_TO_ESTIMATE = 20;

/**
 * Segundos que faltan para terminar de transcribir, según la velocidad real vista hasta ahora, o `null` si todavía
 * no hay datos suficientes (no se inventa una cifra). `transcribingSeconds` es el tiempo que lleva transcribiendo
 * (sin contar la descarga del modelo).
 */
export function estimateRemainingSeconds(input: {
  audioDone: number;
  audioTotal: number;
  transcribingSeconds: number;
}): number | null {
  const { audioDone, audioTotal, transcribingSeconds } = input;
  if (transcribingSeconds < MIN_SECONDS_TO_ESTIMATE || !(audioDone > 0)) return null;
  const speed = audioDone / transcribingSeconds; // segundos de audio por segundo real
  return Math.max(0, (audioTotal - audioDone) / speed);
}

export type ApproxTime =
  | { kind: 'lessThanAMinute' }
  | { kind: 'minutes'; minutes: number }
  | { kind: 'hours'; hours: number; minutes: number };

/** Redondea hacia arriba al minuto (mejor decir "12 min" y terminar antes que lo contrario). */
export function approximateTime(seconds: number): ApproxTime {
  if (seconds < 60) return { kind: 'lessThanAMinute' };
  const totalMinutes = Math.ceil(seconds / 60);
  if (totalMinutes < 60) return { kind: 'minutes', minutes: totalMinutes };
  return { kind: 'hours', hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 };
}
