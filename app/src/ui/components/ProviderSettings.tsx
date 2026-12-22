import { useRef, useState } from 'react';
import type { ProviderId, Settings } from '@/core/settings';
import { useT } from '@/i18n/use-t';
import { createLlmClient } from '@/providers/llm';
import { LlmError, type LlmErrorKind } from '@/providers/llm/errors';
import { AI_PROVIDERS, modelFor } from '@/providers/models';
import styles from '@/ui/pages/App.module.css';

type Check = 'idle' | 'checking' | 'ok' | LlmErrorKind;

/** La clave de un proveedor y, si la hay, su modelo y la prueba de conexión (que no gasta tokens). */
export function ProviderSettings({
  provider,
  form,
  onChange,
}: {
  provider: ProviderId;
  form: Settings;
  onChange: (patch: Partial<Settings>) => void;
}) {
  const t = useT();
  const [check, setCheck] = useState<Check>('idle');
  /** Una respuesta que llega después de cambiar la clave o el modelo ya no vale. */
  const attempt = useRef(0);
  const { name, models } = AI_PROVIDERS[provider];
  const apiKey = form.apiKeys[provider]?.trim() ?? '';
  const model = modelFor(provider, form);

  const change = (patch: Partial<Settings>) => {
    attempt.current += 1;
    setCheck('idle');
    onChange(patch);
  };

  async function test() {
    const mine = ++attempt.current;
    setCheck('checking');
    let result: Check = 'ok';
    try {
      await createLlmClient({ provider, model, apiKey }).check();
    } catch (error) {
      result = error instanceof LlmError ? error.kind : 'network';
    }
    if (attempt.current === mine) setCheck(result);
  }

  const failed = check !== 'idle' && check !== 'checking' && check !== 'ok';
  return (
    <div className={styles.provider}>
      <div>
        <label className="field-label" htmlFor={`key-${provider}`}>
          {t('settings.keys.label', { provider: name })}
        </label>
        <input
          id={`key-${provider}`}
          className="field"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={t('settings.keys.placeholder')}
          value={form.apiKeys[provider] ?? ''}
          onChange={(event) =>
            change({ apiKeys: { ...form.apiKeys, [provider]: event.target.value } })
          }
        />
      </div>
      {apiKey ? (
        <div className={styles.providerRow}>
          <div>
            <label className="field-label" htmlFor={`model-${provider}`}>
              {t('settings.keys.model', { provider: name })}
            </label>
            <select
              id={`model-${provider}`}
              className="field"
              value={model.id}
              onChange={(event) =>
                change({ models: { ...form.models, [provider]: event.target.value } })
              }
            >
              {models.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={check === 'checking'}
            aria-label={t('settings.keys.testLabel', { provider: name })}
            onClick={() => void test()}
          >
            {t('settings.keys.test')}
          </button>
        </div>
      ) : null}
      <div role="status">
        {check === 'checking' ? <p className="muted">{t('settings.keys.testing')}</p> : null}
        {check === 'ok' ? (
          <p className="muted">{t('settings.keys.testOk', { provider: name })}</p>
        ) : null}
        {failed ? (
          <p className={`${styles.warning} ${styles.warningError}`}>
            <span>
              {t(
                check === 'auth'
                  ? 'settings.keys.testAuth'
                  : check === 'model'
                    ? 'settings.keys.testModel'
                    : `ai.error.${check}`,
              )}
            </span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
