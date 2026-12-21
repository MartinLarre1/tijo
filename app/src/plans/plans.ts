// Definición de planes. HOY SOLO EXISTE LA BETA GRATUITA: no hay cobros, cuentas ni pasarela de pago.
// Esto queda preparado para que, el día que se pueda cobrar, solo haya que conectar `getLimits()`
// (ver limits.ts) a una identidad y a un proveedor de pagos. No añadas servicios de pago aquí.

export type PlanId = 'beta' | 'creator' | 'pro';

export type PlanLimits = {
  maxProjects: number;
  maxVideoMinutes: number;
  maxIdeasPerProject: number;
  renderClips: boolean;
};

export type Plan = {
  id: PlanId;
  /** Nombre propio: no se traduce. */
  name: string;
  /** Clave de i18n del precio ("Gratis", "Próximamente"). */
  priceLabel: 'plans.price.free' | 'plans.price.soon';
  active: boolean;
  limits: PlanLimits;
};

export const PLANS: readonly Plan[] = [
  {
    id: 'beta',
    name: 'Beta',
    priceLabel: 'plans.price.free',
    active: true,
    limits: { maxProjects: 20, maxVideoMinutes: 120, maxIdeasPerProject: 100, renderClips: true },
  },
  {
    id: 'creator',
    name: 'Creator',
    priceLabel: 'plans.price.soon',
    active: false,
    // Valores provisionales: el plan no está activo y su página no los muestra.
    limits: { maxProjects: 100, maxVideoMinutes: 240, maxIdeasPerProject: 300, renderClips: true },
  },
  {
    id: 'pro',
    name: 'Pro',
    priceLabel: 'plans.price.soon',
    active: false,
    limits: { maxProjects: 500, maxVideoMinutes: 480, maxIdeasPerProject: 1000, renderClips: true },
  },
];
