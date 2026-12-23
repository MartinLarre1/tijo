import { describe, expect, it } from 'vitest';
import { dictionaries, LOCALES } from '../../src/i18n';
import { getLimits } from '../../src/plans/limits';

describe('límites de la app (gratis, sin cuentas)', () => {
  it('son 20 proyectos, 120 minutos por video y 100 ideas, con clips', () => {
    expect(getLimits()).toEqual({
      maxProjects: 20,
      maxVideoMinutes: 120,
      maxIdeasPerProject: 100,
      renderClips: true,
    });
  });

  it('devuelve una copia: modificarla no altera los límites', () => {
    const copy = getLimits();
    copy.maxProjects = 9999;
    expect(getLimits().maxProjects).toBe(20);
  });

  // La respuesta lleva los números escritos: si cambian los límites, hay que actualizarla.
  it('la pregunta frecuente sobre el precio dice los límites vigentes en todos los idiomas', () => {
    const { maxProjects, maxVideoMinutes, maxIdeasPerProject } = getLimits();
    for (const locale of LOCALES) {
      const answer = dictionaries[locale]['faq.free.a'];
      for (const n of [maxProjects, maxVideoMinutes, maxIdeasPerProject]) {
        expect(answer, `${locale}: ${n}`).toContain(String(n));
      }
    }
  });
});
