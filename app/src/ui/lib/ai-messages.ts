import type { TFunction } from '@/i18n/use-t';
import type { AiProblem } from '@/storage/analysis';

/** El aviso de que la IA no respondió, o no del todo. Lleva enlaces: se muestra con `RichText`. */
export const aiProblemText = (t: TFunction, problem: AiProblem): string =>
  t(`ai.${problem.kind}`, { reason: t(`ai.error.${problem.error}`) });
