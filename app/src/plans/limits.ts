import { PLANS, type Plan, type PlanId, type PlanLimits } from './plans';

/** El único plan vigente. Cuando existan cuentas, esto dejará de ser una constante. */
export const ACTIVE_PLAN_ID: PlanId = 'beta';

export function getActivePlan(): Plan {
  const plan = PLANS.find((candidate) => candidate.id === ACTIVE_PLAN_ID && candidate.active);
  if (!plan) throw new Error(`El plan activo "${ACTIVE_PLAN_ID}" no existe o no está activo.`);
  return plan;
}

/**
 * Límites que aplica la app. Hoy devuelve SIEMPRE los de la beta.
 * Devuelve una copia para que nadie modifique la definición por accidente.
 */
export function getLimits(): PlanLimits {
  return { ...getActivePlan().limits };
}
