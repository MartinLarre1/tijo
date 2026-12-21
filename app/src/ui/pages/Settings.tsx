import { useCallback, useState } from 'react';
import { formatBytes } from '@/core/format';
import {
  IDEAS_PROVIDERS,
  PROVIDERS,
  clampLengths,
  type ProviderId,
  type Settings,
} from '@/core/settings';
import { TRANSCRIPTION_ENGINES } from '@/core/types';
import { LOCALES, type Locale } from '@/i18n';
import { useT } from '@/i18n/use-t';
import {
  clearApiKeys,
  deleteAllData,
  getSettings,
  getStorageEstimate,
  saveSettings,
} from '@/storage/db';
import { ConfirmDialog } from '@/ui/components/Dialog';
import { RichText } from '@/ui/components/RichText';
import { useAsync } from '@/ui/lib/use-async';
import { usePageTitle } from '@/ui/lib/use-page-title';
import { usePreferences } from '@/ui/state/preferences';
import { THEME_PREFERENCES } from '@/core/theme';
import styles from './App.module.css';

// Nombres propios de los proveedores: no se traducen.
const PROVIDER_NAMES: Record<ProviderId, string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  gemini: 'Google Gemini',
  groq: 'Groq',
};
const LOCALE_NAMES: Record<Locale, string> = { es: 'Español', en: 'English' };

export function Component() {
  const t = useT();
  usePageTitle('pages.settings');

  const theme = usePreferences((state) => state.theme);
  const setTheme = usePreferences((state) => state.setTheme);
  const locale = usePreferences((state) => state.locale);
  const setLocale = usePreferences((state) => state.setLocale);

  const loadSettings = useCallback(() => getSettings(), []);
  const { data, reload } = useAsync(loadSettings);
  const loadEstimate = useCallback(() => getStorageEstimate(), []);
  const { data: estimate } = useAsync(loadEstimate);

  const [draft, setDraft] = useState<Settings | null>(null);
  const [status, setStatus] = useState<'idle' | 'saved' | 'cleared' | 'error' | 'blocked'>('idle');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const form = draft ?? data;
  if (!form) return <p role="status">{t('common.loading')}</p>;

  const update = (patch: Partial<Settings>) => {
    setStatus('idle');
    setDraft({ ...form, ...patch });
  };

  async function save() {
    if (!form) return;
    try {
      const { min, max } = clampLengths(form.defaultMinLen, form.defaultMaxLen);
      await saveSettings({ ...form, defaultMinLen: min, defaultMaxLen: max });
      setDraft(null);
      reload();
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  }

  async function clearKeys() {
    await clearApiKeys();
    setDraft(null);
    reload();
    setStatus('cleared');
  }

  async function eraseEverything() {
    // Si otra pestaña con la base abierta no la libera, se avisa en vez de quedarse esperando sin decir nada.
    await deleteAllData({ onBlocked: () => setStatus('blocked') });
    window.location.assign('/');
  }

  const statusText =
    status === 'saved'
      ? t('settings.saved')
      : status === 'cleared'
        ? t('settings.keys.cleared')
        : status === 'blocked'
          ? t('settings.data.blocked')
          : status === 'error'
            ? t('projects.error.generic', { details: '' })
            : '';

  return (
    <div className={`${styles.stack} ${styles.narrow}`}>
      <div className={styles.headText}>
        <h1 className={styles.title}>{t('settings.title')}</h1>
        <p className="lead">{t('settings.intro')}</p>
      </div>

      <section className={styles.section} aria-labelledby="appearance-title">
        <h2 id="appearance-title" className={styles.sectionTitle}>
          {t('settings.appearance.title')}
        </h2>
        <fieldset className={styles.group}>
          <legend>{t('settings.appearance.theme')}</legend>
          {THEME_PREFERENCES.map((value) => (
            <label key={value} className={styles.radio}>
              <input
                type="radio"
                name="theme"
                value={value}
                checked={theme === value}
                onChange={() => setTheme(value)}
              />
              <span>{t(`settings.appearance.${value}`)}</span>
            </label>
          ))}
        </fieldset>
        <div>
          <label className="field-label" htmlFor="ui-language">
            {t('settings.appearance.language')}
          </label>
          <select
            id="ui-language"
            className="field"
            value={locale}
            onChange={(event) => setLocale(event.target.value as Locale)}
          >
            {LOCALES.map((code) => (
              <option key={code} value={code} lang={code}>
                {LOCALE_NAMES[code]}
              </option>
            ))}
          </select>
        </div>
      </section>

      <form
        className={styles.stack}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <section className={styles.section} aria-labelledby="transcription-title">
          <h2 id="transcription-title" className={styles.sectionTitle}>
            {t('settings.transcription.title')}
          </h2>
          <fieldset className={styles.group}>
            <legend className="sr-only">{t('settings.transcription.title')}</legend>
            {TRANSCRIPTION_ENGINES.map((engine) => (
              <label key={engine} className={styles.radio}>
                <input
                  type="radio"
                  name="engine"
                  value={engine}
                  checked={form.transcriptionEngine === engine}
                  onChange={() => update({ transcriptionEngine: engine })}
                />
                <span>{t(`newProject.engine.${engine}`)}</span>
              </label>
            ))}
          </fieldset>
          {form.transcriptionEngine === 'groq' || form.transcriptionEngine === 'openai' ? (
            <p className="muted">{t('newProject.engine.remoteWarning')}</p>
          ) : null}
        </section>

        <section className={styles.section} aria-labelledby="ideas-title">
          <h2 id="ideas-title" className={styles.sectionTitle}>
            {t('settings.ideas.title')}
          </h2>
          <div>
            <label className="field-label" htmlFor="ideas-provider">
              {t('settings.ideas.provider')}
            </label>
            <select
              id="ideas-provider"
              className="field"
              value={form.ideasProvider}
              onChange={(event) =>
                update({ ideasProvider: event.target.value as Settings['ideasProvider'] })
              }
            >
              {IDEAS_PROVIDERS.map((provider) => (
                <option key={provider} value={provider}>
                  {provider === 'heuristic'
                    ? t('settings.ideas.heuristic')
                    : PROVIDER_NAMES[provider]}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="keys-title">
          <h2 id="keys-title" className={styles.sectionTitle}>
            {t('settings.keys.title')}
          </h2>
          <p className="muted">{t('settings.keys.privacy')}</p>
          {PROVIDERS.map((provider) => (
            <div key={provider}>
              <label className="field-label" htmlFor={`key-${provider}`}>
                {t('settings.keys.label', { provider: PROVIDER_NAMES[provider] })}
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
                  update({ apiKeys: { ...form.apiKeys, [provider]: event.target.value } })
                }
              />
            </div>
          ))}
          <p className="muted">
            <RichText text={t('settings.keys.help')} />
          </p>
          <p className="muted">{t('settings.keys.soon')}</p>
          <div>
            <button type="button" className="btn btn-secondary" onClick={() => void clearKeys()}>
              {t('settings.keys.clear')}
            </button>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="defaults-title">
          <h2 id="defaults-title" className={styles.sectionTitle}>
            {t('settings.defaults.title')}
          </h2>
          <div className={styles.grid2}>
            <div>
              <label className="field-label" htmlFor="default-min">
                {t('newProject.fields.lengthMin')}
              </label>
              <input
                id="default-min"
                className="field"
                type="number"
                inputMode="numeric"
                min={10}
                max={90}
                value={form.defaultMinLen}
                onChange={(event) => update({ defaultMinLen: Number(event.target.value) })}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="default-max">
                {t('newProject.fields.lengthMax')}
              </label>
              <input
                id="default-max"
                className="field"
                type="number"
                inputMode="numeric"
                min={10}
                max={90}
                value={form.defaultMaxLen}
                onChange={(event) => update({ defaultMaxLen: Number(event.target.value) })}
              />
            </div>
          </div>
          <p className="field-hint">{t('newProject.fields.lengthHint')}</p>
        </section>

        <div className={styles.formActions}>
          <button type="submit" className="btn btn-primary">
            {t('settings.save')}
          </button>
          <p role="status" className="muted">
            {statusText}
          </p>
        </div>
      </form>

      <section className={styles.section} aria-labelledby="data-title">
        <h2 id="data-title" className={styles.sectionTitle}>
          {t('settings.data.title')}
        </h2>
        {estimate ? (
          <p className="muted">
            {t('settings.data.storage', {
              used: formatBytes(estimate.usage),
              total: formatBytes(estimate.quota),
            })}
          </p>
        ) : null}
        <div>
          <button
            type="button"
            className="btn btn-secondary btn-danger-outline"
            onClick={() => setConfirmDelete(true)}
          >
            {t('settings.data.deleteAll')}
          </button>
        </div>
      </section>

      <ConfirmDialog
        open={confirmDelete}
        danger
        title={t('settings.data.deleteTitle')}
        message={t('settings.data.deleteText')}
        confirmLabel={t('settings.data.deleteConfirm')}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          void eraseEverything();
        }}
      />
    </div>
  );
}
