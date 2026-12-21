import { useEffect, useState } from 'react';
import { useT, type TFunction } from '@/i18n/use-t';
import { BrowserNotice } from '@/ui/components/BrowserNotice';
import { CheckIcon, CrossIcon } from '@/ui/components/icons';
import {
  collectCapabilities,
  formatBytes,
  formatReport,
  type CapabilityReport,
} from '@/ui/lib/capabilities';
import { copyText } from '@/ui/lib/report-error';
import { usePageTitle } from '@/ui/lib/use-page-title';
import styles from './Page.module.css';

type RowId =
  | 'browser'
  | 'webGpu'
  | 'sharedArrayBuffer'
  | 'isolated'
  | 'webAssembly'
  | 'workers'
  | 'webCodecs'
  | 'audioDecoder'
  | 'transcription'
  | 'models'
  | 'cores'
  | 'memory'
  | 'storage'
  | 'indexedDB'
  | 'opfs'
  | 'fileAccess'
  | 'ffmpeg';

type Status = 'yes' | 'no' | 'unknown' | 'pending';
type Row = { id: RowId; status?: Status; text?: string };
type Group = { id: 'browser' | 'processing' | 'storage'; rows: Row[] };

const flag = (value: boolean | null): Status => (value === null ? 'unknown' : value ? 'yes' : 'no');

function buildGroups(r: CapabilityReport, t: TFunction): Group[] {
  return [
    {
      id: 'browser',
      rows: [
        {
          id: 'browser',
          text: t('diagnostics.value.browser', {
            name: r.browser.name ?? t('common.unknownBrowser'),
            version: r.browser.version ?? '?',
          }),
        },
      ],
    },
    {
      id: 'processing',
      rows: [
        { id: 'webGpu', status: flag(r.webGpu) },
        { id: 'webAssembly', status: flag(r.webAssembly) },
        { id: 'workers', status: flag(r.workers) },
        { id: 'sharedArrayBuffer', status: flag(r.sharedArrayBuffer) },
        { id: 'isolated', status: flag(r.crossOriginIsolated) },
        { id: 'webCodecs', status: flag(r.webCodecs) },
        { id: 'audioDecoder', status: flag(r.aacDecoding) },
        {
          id: 'transcription',
          text:
            r.cpuThreads > 1
              ? t('diagnostics.value.engineCpu', { n: r.cpuThreads })
              : t('diagnostics.value.engineCpuOne'),
        },
        {
          id: 'cores',
          text: r.cores === null ? undefined : t('diagnostics.value.cores', { n: r.cores }),
          status: r.cores === null ? 'unknown' : undefined,
        },
        // TODO(fase 8): prueba real de ffmpeg.wasm cuando exista el render de clips.
        { id: 'ffmpeg', status: 'pending' },
      ],
    },
    {
      id: 'storage',
      rows: [
        {
          id: 'memory',
          text: r.memoryGb === null ? undefined : t('diagnostics.value.memory', { n: r.memoryGb }),
          status: r.memoryGb === null ? 'unknown' : undefined,
        },
        {
          id: 'storage',
          text: r.storage
            ? t('diagnostics.value.storage', {
                free: formatBytes(Math.max(0, r.storage.quota - r.storage.usage)),
                total: formatBytes(r.storage.quota),
              })
            : undefined,
          status: r.storage ? undefined : 'unknown',
        },
        {
          id: 'models',
          text:
            r.models === null
              ? undefined
              : r.models.length === 0
                ? t('diagnostics.value.modelsNone')
                : t('diagnostics.value.modelsList', {
                    list: r.models.map((id) => `Whisper ${id}`).join(', '),
                  }),
          status: r.models === null ? 'unknown' : undefined,
        },
        { id: 'indexedDB', status: flag(r.indexedDB) },
        { id: 'opfs', status: flag(r.opfs) },
        { id: 'fileAccess', status: flag(r.fileAccess) },
      ],
    },
  ];
}

function StatusValue({ status, t }: { status: Status; t: TFunction }) {
  if (status === 'yes') {
    return (
      <span className={`${styles.rowValue} ${styles.valueYes}`}>
        <CheckIcon size={18} />
        {t('diagnostics.status.yes')}
      </span>
    );
  }
  return (
    <span className={`${styles.rowValue} ${styles.valueMuted}`}>
      {status === 'no' ? <CrossIcon size={18} /> : null}
      {t(`diagnostics.status.${status}`)}
    </span>
  );
}

export function Component() {
  const t = useT();
  usePageTitle('pages.diagnostics');
  const [report, setReport] = useState<CapabilityReport | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    let cancelled = false;
    void collectCapabilities().then((result) => {
      if (!cancelled) setReport(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function onCopy() {
    if (!report) return;
    setCopyState((await copyText(formatReport(report))) ? 'copied' : 'failed');
  }

  return (
    <div className={`container ${styles.page}`}>
      <header className={styles.head}>
        <h1 className={styles.title}>{t('diagnostics.title')}</h1>
        <p className="lead">{t('diagnostics.intro')}</p>
      </header>

      <div className={styles.narrow}>
        <BrowserNotice />
      </div>

      {report ? (
        <div className={`${styles.narrow} ${styles.stack}`}>
          {buildGroups(report, t).map((group) => (
            <section key={group.id} className={styles.group} aria-labelledby={`group-${group.id}`}>
              <h2 id={`group-${group.id}`} className={styles.sectionTitle}>
                {t(`diagnostics.group.${group.id}`)}
              </h2>
              <ul className={styles.rows}>
                {group.rows.map((row) => (
                  <li key={row.id} className={styles.row}>
                    <div>
                      <p className={styles.rowLabel}>{t(`diagnostics.row.${row.id}.label`)}</p>
                      <p className={styles.rowNote}>{t(`diagnostics.row.${row.id}.note`)}</p>
                    </div>
                    {row.text !== undefined ? (
                      <span className={`mono ${styles.rowValue}`}>{row.text}</span>
                    ) : (
                      <StatusValue status={row.status ?? 'unknown'} t={t} />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <div className={styles.copyBar}>
            <button type="button" className="btn btn-secondary" onClick={() => void onCopy()}>
              {t('diagnostics.copy')}
            </button>
            <p className="muted" role="status">
              {copyState === 'copied' ? t('diagnostics.copied') : null}
              {copyState === 'failed' ? t('diagnostics.copyError') : null}
              {copyState === 'idle' ? t('diagnostics.copyHint') : null}
            </p>
          </div>
        </div>
      ) : (
        <p className="muted" role="status">
          {t('diagnostics.loading')}
        </p>
      )}
    </div>
  );
}
