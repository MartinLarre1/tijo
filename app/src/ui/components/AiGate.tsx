import { useCallback, useRef, useState, type ReactNode } from 'react';
import { formatUsd } from '@/core/format';
import { useLocale, useT, type TFunction } from '@/i18n/use-t';
import type { Locale } from '@/i18n';
import { isLargeRequest, type AiEstimate } from '@/providers/ideas/ai';
import { AI_PROVIDERS, type AiTarget } from '@/providers/models';
import type { AiDecision } from '@/storage/analysis';
import { Dialog } from './Dialog';
import styles from './Dialog.module.css';

export type AiInfo = { estimate: AiEstimate; target: AiTarget };

function describe(t: TFunction, locale: Locale, { estimate, target }: AiInfo): string {
  const { cost } = estimate;
  return t('ai.sending', {
    provider: AI_PROVIDERS[target.provider].name,
    model: target.model.label,
    tokens: new Intl.NumberFormat(locale).format(Math.round(estimate.inputTokens / 100) * 100),
    requests: estimate.requests,
    cost:
      cost < 0.01 ? t('ai.lessThan', { cost: formatUsd(0.01, locale) }) : formatUsd(cost, locale),
  });
}

/**
 * Lo que la persona ve antes de que su texto salga hacia la IA: a quién, cuánto y qué cuesta. Si es caro (o si se
 * pide con `always`) hay que confirmarlo; si no, basta con mostrarlo mientras trabaja (`info`).
 */
export function useAiGate(): {
  confirm: (estimate: AiEstimate, target: AiTarget, always?: boolean) => Promise<AiDecision>;
  /** Texto con el proveedor y el costo del último envío. */
  info: string | null;
  providerName: string;
  dialog: ReactNode;
} {
  const t = useT();
  const locale = useLocale();
  const [current, setCurrent] = useState<AiInfo | null>(null);
  const [open, setOpen] = useState(false);
  const resolver = useRef<((decision: AiDecision) => void) | null>(null);

  const confirm = useCallback((estimate: AiEstimate, target: AiTarget, always = false) => {
    setCurrent({ estimate, target });
    if (!always && !isLargeRequest(estimate)) return Promise.resolve<AiDecision>('ai');
    setOpen(true);
    return new Promise<AiDecision>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const decide = (decision: AiDecision) => {
    // Cerrar el diálogo vuelve a disparar `onClose`: solo cuenta la primera respuesta.
    resolver.current?.(decision);
    resolver.current = null;
    setOpen(false);
    if (decision !== 'ai') setCurrent(null);
  };

  const provider = current ? AI_PROVIDERS[current.target.provider] : null;
  const info = current ? describe(t, locale, current) : null;
  const dialog = (
    <Dialog
      open={open}
      title={t('ai.confirm.title', { provider: provider?.name ?? '' })}
      onClose={() => decide('cancel')}
    >
      <p className="muted">{info}</p>
      {provider?.freeTier ? <p className="muted">{t('ai.confirm.free')}</p> : null}
      <div className={styles.actions}>
        <button type="button" className="btn btn-secondary" onClick={() => decide('cancel')}>
          {t('common.cancel')}
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => decide('rules')}>
          {t('ai.confirm.rules')}
        </button>
        <button type="button" className="btn btn-primary" onClick={() => decide('ai')}>
          {t('ai.confirm.send')}
        </button>
      </div>
    </Dialog>
  );
  return { confirm, info, providerName: provider?.name ?? '', dialog };
}
