import { describe, expect, it } from 'vitest';
import { dictionaries } from '../../src/i18n';
import { getActivePlan, getLimits } from '../../src/plans/limits';
import { PLANS } from '../../src/plans/plans';

describe('planes (beta gratuita, sin cobros)', () => {
  it('solo la beta está activa', () => {
    expect(PLANS.filter((plan) => plan.active).map((plan) => plan.id)).toEqual(['beta']);
  });

  it('getLimits() devuelve siempre los límites de la beta', () => {
    const beta = PLANS.find((plan) => plan.id === 'beta');
    expect(getActivePlan().id).toBe('beta');
    expect(getLimits()).toEqual(beta?.limits);
  });

  it('los límites son enteros positivos y finitos', () => {
    const limits = getLimits();
    for (const value of [limits.maxProjects, limits.maxVideoMinutes, limits.maxIdeasPerProject]) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
    }
    expect(limits.maxVideoMinutes).toBe(120); // 2 horas por video, según los requisitos
  });

  it('devuelve una copia: modificarla no altera el plan', () => {
    const copy = getLimits();
    copy.maxProjects = 9999;
    expect(getLimits().maxProjects).toBe(20);
  });

  it('cada plan tiene id único y su precio y descripción existen en i18n', () => {
    expect(new Set(PLANS.map((plan) => plan.id)).size).toBe(PLANS.length);
    for (const plan of PLANS) {
      expect(dictionaries.es[plan.priceLabel], plan.priceLabel).toBeTruthy();
      expect(dictionaries.es[`plans.description.${plan.id}`], plan.id).toBeTruthy();
    }
  });
});
