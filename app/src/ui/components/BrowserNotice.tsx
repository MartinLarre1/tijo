import { useId, useMemo } from 'react';
import { Link } from 'react-router';
import { useT } from '@/i18n/use-t';
import { quickAssessment } from '@/ui/lib/capabilities';
import { AlertIcon } from './icons';

/**
 * Aviso de navegador. No sale nada si todo está bien.
 * - `limited`: Firefox, Safari o un Chromium viejo (funciona con restricciones).
 * - `unsupported`: falta algo esencial (WebAssembly, Workers o IndexedDB).
 */
export function BrowserNotice() {
  const t = useT();
  const titleId = useId();
  const { browser, assessment } = useMemo(() => quickAssessment(), []);
  if (assessment.tier === 'full') return null;

  const unsupported = assessment.tier === 'unsupported';
  const missing = assessment.missing.map((feature) => t(`browser.feature.${feature}`)).join(', ');

  return (
    <section
      className={`notice ${unsupported ? 'notice-error' : ''}`}
      role={unsupported ? 'alert' : undefined}
      aria-labelledby={titleId}
    >
      <span className="notice-icon">
        <AlertIcon size={22} />
      </span>
      <div className="notice-body">
        {/* No es un encabezado: el aviso puede ir antes o después del <h1> sin romper el orden de títulos. */}
        <p id={titleId} className="notice-title">
          {t(unsupported ? 'browser.unsupported.title' : 'browser.limited.title')}
        </p>
        <p>
          {unsupported
            ? t('browser.unsupported.text', { missing })
            : t('browser.limited.text', { browser: browser.name ?? t('common.unknownBrowser') })}
        </p>
        <Link to="/ayuda/diagnostico">
          {t(unsupported ? 'browser.unsupported.link' : 'browser.limited.link')}
        </Link>
      </div>
    </section>
  );
}
