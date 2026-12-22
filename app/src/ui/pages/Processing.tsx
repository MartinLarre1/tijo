import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ACCEPT_MEDIA } from '@/core/files';
import { formatBytes, formatDuration, formatTimecode } from '@/core/format';
import {
  PROCESSING_STAGES,
  approximateTime,
  estimateRemainingSeconds,
  overallFraction,
  stageState,
} from '@/core/processing-stages';
import type { Project } from '@/core/types';
import { useLocale, useT, type TFunction } from '@/i18n/use-t';
import { WHISPER_MODELS, modelForEngine } from '@/providers/transcription/models';
import type { LlmErrorKind } from '@/providers/llm/errors';
import { AI_PROVIDERS } from '@/providers/models';
import { AbortedError, type ReadyInfo } from '@/providers/transcription/types';
import {
  discardProcessing,
  getProject,
  getSettings,
  saveSettings,
  updateProject,
} from '@/storage/db';
import {
  getProcessingState,
  processProject,
  type ProcessingFailure,
  type ProcessingProgress,
  type ProcessingState,
} from '@/storage/processing';
import { useAiGate } from '@/ui/components/AiGate';
import { CheckIcon } from '@/ui/components/icons';
import { ConfirmDialog } from '@/ui/components/Dialog';
import { RichText } from '@/ui/components/RichText';
import { forgetFile, peekFile } from '@/ui/lib/pending-file';
import { realProcessingDeps, remoteService } from '@/ui/lib/processing-deps';
import { buildErrorReport, copyText } from '@/ui/lib/report-error';
import { useAsync } from '@/ui/lib/use-async';
import { usePageTitle } from '@/ui/lib/use-page-title';
import { useVideoSource } from '@/ui/lib/use-video-source';
import styles from './Processing.module.css';

type Loaded = { project: Project; state: ProcessingState };

type Phase =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'paused' }
  | { kind: 'failed'; failure: ProcessingFailure; detail?: string; service?: LlmErrorKind }
  | { kind: 'error'; error: unknown };

/** Tiempos de ESTA ejecución (la velocidad se mide solo con lo que se hizo desde que empezó). */
type Timing = { startedAt: number; transcribeStartedAt: number | null; baselineSeconds: number };

type WakeLockLike = { release(): Promise<void> };

/** "es" -> "español" (o "Spanish" con la interfaz en inglés); si el navegador no lo sabe, el código. */
function languageName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Fallos que dependen del archivo: reintentar con el mismo no sirve, hay que elegir otro. */
const FILE_PROBLEMS: ProcessingFailure[] = ['wrongFile', 'noAudio', 'cannotDecode', 'unreadable'];

/** Pide que la pantalla no se apague mientras trabaja (una transcripción larga dura minutos u horas). */
async function keepScreenOn(): Promise<WakeLockLike | null> {
  try {
    const nav = navigator as Navigator & {
      wakeLock?: { request(type: 'screen'): Promise<WakeLockLike> };
    };
    return (await nav.wakeLock?.request('screen')) ?? null;
  } catch {
    return null;
  }
}

export function Component() {
  const t = useT();
  const { id = '' } = useParams();
  usePageTitle('pages.processing');

  const load = useCallback(async (): Promise<Loaded | null> => {
    const project = await getProject(id);
    return project ? { project, state: await getProcessingState(id) } : null;
  }, [id]);
  const { data, error, reload } = useAsync(load);

  if (error && data === undefined) {
    return (
      <p className={`${styles.notice} ${styles.noticeError}`} role="alert">
        {t('common.loadError')}
      </p>
    );
  }
  if (data === undefined) return <p role="status">{t('common.loading')}</p>;
  if (data === null) {
    return (
      <div className={styles.screen}>
        <h1 className={styles.title}>{t('projectView.notFoundTitle')}</h1>
        <p className="lead">{t('projectView.notFoundText')}</p>
        <div>
          <Link className="btn btn-primary" to="/app">
            {t('projectView.back')}
          </Link>
        </div>
      </div>
    );
  }
  return <ProcessingScreen key={data.project.id} data={data} reload={reload} />;
}

function ProcessingScreen({ data, reload }: { data: Loaded; reload: () => void }) {
  const t = useT();
  const locale = useLocale();
  const navigate = useNavigate();
  const location = useLocation();
  const { project } = data;

  const [saved, setSaved] = useState(data.state);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [progress, setProgress] = useState<ProcessingProgress | null>(null);
  const [timing, setTiming] = useState<Timing | null>(null);
  /** Se recuerdan aparte: cada aviso de progreso reemplaza al anterior y solo algunos traen estos datos. */
  const [loadedModel, setLoadedModel] = useState<ReadyInfo | null>(null);
  const [resumed, setResumed] = useState<ProcessingProgress['resumed']>(undefined);
  const [language, setLanguage] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  /** El archivo que espera a que la persona acepte enviar su audio a Groq u OpenAI. */
  const [awaitingConsent, setAwaitingConsent] = useState<{ file: File | null } | null>(null);
  const { confirm: confirmAi, info: aiInfo, providerName: aiName, dialog: aiDialog } = useAiGate();
  const service = remoteService(project.settings.engine);
  const serviceName = service ? AI_PROVIDERS[service].name : '';
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');

  const controller = useRef<AbortController | null>(null);
  const intent = useRef<'pause' | 'discard'>('pause');
  /** Se lee con una función: otro manejador (Pausar, Cancelar) lo cambia mientras `start` espera. */
  const intentNow = () => intent.current;
  /** Cada ejecución tiene su número: una vieja que termina tarde no pisa a la nueva (React corre los efectos dos veces en desarrollo). */
  const runId = useRef(0);
  const mounted = useRef(false);
  const autoStarted = useRef(false);
  const { source, reconnect } = useVideoSource(project);
  // El archivo que se usará. Lo elegido (o traído desde "Nuevo proyecto") manda sobre lo que resuelva el archivo
  // enlazado: ese se resuelve más tarde y, si no está disponible, no debe pisar el que la persona ya dio.
  const [chosen, setChosen] = useState<File | null>(() => peekFile(project.id) ?? null);
  const file = chosen ?? (source.status === 'ready' ? source.file : null);

  const running = phase.kind === 'running';
  const hasWork = saved.audio !== null || saved.transcribedBlocks > 0;

  // ---- ciclo de vida: salir de la pantalla PAUSA el trabajo (lo hecho queda guardado) ----
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      intent.current = 'pause';
      controller.current?.abort();
      autoStarted.current = false;
    };
  }, []);

  // El reloj solo corre mientras trabaja.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);

  const start = useCallback(
    async (file: File | null) => {
      const abort = new AbortController();
      controller.current = abort;
      intent.current = 'pause';
      const myRun = ++runId.current;
      forgetFile(project.id);
      const startedAt = Date.now();
      setNow(startedAt);
      setTiming({ startedAt, transcribeStartedAt: null, baselineSeconds: 0 });
      setProgress({ stage: 'read', fraction: 0 });
      setLoadedModel(null);
      setLanguage(null);
      setResumed(undefined);
      setCopied('idle');
      setPhase({ kind: 'running' });
      const lock = await keepScreenOn();
      const current = () => mounted.current && runId.current === myRun;

      try {
        const outcome = await processProject(project.id, file, {
          deps: realProcessingDeps,
          fallbackLanguage: locale,
          ai: { confirm: confirmAi },
          signal: abort.signal,
          onProgress: (next) => {
            if (!current()) return;
            setProgress(next);
            if (next.model) setLoadedModel(next.model);
            if (next.resumed) setResumed(next.resumed);
            if (next.language) setLanguage(next.language);
            if (next.audioSeconds) {
              const done = next.audioSeconds.done;
              setTiming((before) =>
                before && before.transcribeStartedAt === null
                  ? { ...before, transcribeStartedAt: Date.now(), baselineSeconds: done }
                  : before,
              );
            }
          },
        });
        if (!current()) return;
        if (outcome.status === 'ok') {
          void navigate(`/app/p/${project.id}`, {
            replace: true,
            state: outcome.aiProblem ? { aiProblem: outcome.aiProblem } : null,
          });
          return;
        }
        setSaved(await getProcessingState(project.id));
        setPhase({
          kind: 'failed',
          failure: outcome.reason,
          detail: outcome.detail,
          service: outcome.service,
        });
      } catch (failure) {
        if (!current()) return;
        if (failure instanceof AbortedError) {
          const discarding = intentNow() === 'discard';
          if (discarding) await discardProcessing(project.id);
          setSaved(await getProcessingState(project.id));
          setPhase(discarding ? { kind: 'idle' } : { kind: 'paused' });
        } else {
          setSaved(await getProcessingState(project.id));
          setPhase({ kind: 'error', error: failure });
        }
      } finally {
        void lock?.release();
        if (controller.current === abort) controller.current = null;
      }
    },
    [confirmAi, locale, navigate, project.id],
  );

  /** Empieza, pero antes de que salga audio de este navegador por primera vez pide permiso. */
  const beginId = useRef(0);
  const begin = useCallback(
    async (file: File | null) => {
      const mine = ++beginId.current;
      if (service) {
        const { apiKeys, remoteAudioConfirmed } = await getSettings();
        if (!mounted.current || beginId.current !== mine) return;
        // Sin clave no se pregunta nada: al empezar se explica que falta.
        if (apiKeys[service] && !remoteAudioConfirmed[service]) {
          setAwaitingConsent({ file });
          return;
        }
      }
      await start(file);
    },
    [service, start],
  );

  async function acceptRemoteAudio() {
    const waiting = awaitingConsent;
    setAwaitingConsent(null);
    if (!service || !waiting) return;
    const { remoteAudioConfirmed } = await getSettings();
    await saveSettings({ remoteAudioConfirmed: { ...remoteAudioConfirmed, [service]: true } });
    await start(waiting.file);
  }

  // Si se llega desde "Nuevo proyecto", empieza solo en cuanto el archivo está disponible.
  // Solo si el archivo llegó EN MEMORIA desde "Nuevo proyecto": el `state` del historial sobrevive a una recarga,
  // y entonces no hay que arrancar solo con el archivo que la persona elija después.
  const [autostart] = useState(
    () =>
      (location.state as { autostart?: boolean } | null)?.autostart === true &&
      peekFile(project.id) !== undefined,
  );
  useEffect(() => {
    if (!autostart || autoStarted.current || file === null || phase.kind !== 'idle') return;
    autoStarted.current = true;
    void begin(file);
  }, [autostart, file, phase.kind, begin]);

  const pause = () => {
    intent.current = 'pause';
    controller.current?.abort();
  };
  const discard = () => {
    setConfirmDiscard(false);
    if (running) {
      intent.current = 'discard';
      controller.current?.abort();
      return;
    }
    void discardProcessing(project.id).then(async () => {
      setSaved(await getProcessingState(project.id));
      setPhase({ kind: 'idle' });
    });
  };

  async function switchToLocalEngine() {
    await updateProject(project.id, { settings: { ...project.settings, engine: 'local-base' } });
    reload();
    setPhase({ kind: 'idle' });
  }

  async function copyDetails() {
    const error =
      phase.kind === 'error'
        ? phase.error
        : new Error(
            phase.kind === 'failed'
              ? `${phase.failure} ${phase.service ?? ''} ${phase.detail ?? ''}`
              : 'sin error',
          );
    setCopied((await copyText(buildErrorReport(error))) ? 'ok' : 'failed');
  }

  // ---------- Qué mostrar ----------
  const model = modelForEngine(project.settings.engine);
  const modelSize = model ? formatBytes(WHISPER_MODELS[model].downloadBytes.wasm) : '';
  const stage = progress?.stage ?? 'read';
  const overall = progress ? overallFraction(progress.stage, progress.fraction) : 0;

  const audio = progress?.audioSeconds;
  const transcribingSeconds = timing?.transcribeStartedAt
    ? (now - timing.transcribeStartedAt) / 1000
    : 0;
  const remaining =
    audio && timing
      ? estimateRemainingSeconds({
          audioDone: audio.done - timing.baselineSeconds,
          audioTotal: audio.total - timing.baselineSeconds,
          transcribingSeconds,
        })
      : null;

  // Si el audio ya está todo extraído, se puede seguir sin volver a elegir el video.
  const resumable =
    saved.audio !== null && saved.audio.total > 0 && saved.audio.done === saved.audio.total;
  const canStart = file !== null || resumable;
  const startLabel =
    phase.kind === 'failed' || phase.kind === 'error'
      ? t('processing.retry')
      : hasWork
        ? t('processing.resume')
        : t('processing.start');

  return (
    <div className={styles.screen}>
      <div className={styles.head}>
        <div>
          <Link className="btn btn-secondary btn-sm" to={`/app/p/${project.id}`}>
            {t('processing.back')}
          </Link>
        </div>
        <h1 className={styles.title}>{t('processing.title')}</h1>
        <p className="lead">
          {service ? t('processing.introRemote', { provider: serviceName }) : t('processing.intro')}
        </p>
        <p className={`muted ${styles.file}`}>
          {t('processing.file')}: <span className="mono">{project.source.fileName}</span>
        </p>
      </div>

      {phase.kind === 'paused' ? (
        <p className={styles.notice} role="status">
          <strong>{t('processing.pausedTitle')}</strong> {t('processing.pausedText')}
        </p>
      ) : null}

      {phase.kind === 'failed' ? (
        <FailureNotice
          t={t}
          failure={phase.failure}
          service={phase.service}
          detail={phase.detail}
          copied={copied}
          onCopy={() => void copyDetails()}
          onLocal={() => void switchToLocalEngine()}
        />
      ) : null}

      {phase.kind === 'error' ? (
        <div className={`${styles.notice} ${styles.noticeError}`} role="alert">
          <h2>{t('processing.error.title')}</h2>
          <p>{t('processing.error.text')}</p>
          <div className={styles.actions}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void copyDetails()}
            >
              {t('processing.copyDetails')}
            </button>
          </div>
          {copied !== 'idle' ? (
            <p className="muted" role="status">
              {copied === 'ok' ? t('processing.copied') : t('processing.copyFailed')}
            </p>
          ) : null}
        </div>
      ) : null}

      {!running ? (
        <section className={styles.panel} aria-labelledby="processing-start">
          <h2 id="processing-start" className="sr-only">
            {t('processing.startTitle')}
          </h2>
          {hasWork ? (
            <p role="status">
              {t('processing.resumeNote', {
                audio: saved.audio?.done ?? 0,
                total: saved.audio?.total ?? 0,
                transcribed: saved.transcribedBlocks,
              })}
            </p>
          ) : null}
          <ul className={styles.notes}>
            <li>
              {service
                ? t('processing.privacyRemote', { provider: serviceName })
                : t('processing.privacy')}
            </li>
            {project.settings.mode === 'ai' ? <li>{t('processing.privacyAi')}</li> : null}
            {model ? <li>{t('processing.modelNote', { size: modelSize })}</li> : null}
            {service ? null : <li>{t('processing.howLong')}</li>}
            <li>{t('processing.keepOpen')}</li>
          </ul>

          <FileSource
            t={t}
            status={file ? 'ready' : source.status}
            resumable={resumable && file === null}
            forcePick={phase.kind === 'failed' && FILE_PROBLEMS.includes(phase.failure)}
            onReconnect={() => void reconnect()}
            onPick={setChosen}
          />

          <div className={styles.actions}>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              disabled={!canStart}
              onClick={() => void begin(file)}
            >
              {startLabel}
            </button>
            {hasWork ? (
              <button
                type="button"
                className="btn btn-secondary btn-lg"
                onClick={() => setConfirmDiscard(true)}
              >
                {t('processing.discard')}
              </button>
            ) : null}
          </div>
        </section>
      ) : (
        <section className={styles.panel} aria-labelledby="processing-running">
          <h2 id="processing-running" className="sr-only">
            {t('processing.runningTitle')}
          </h2>
          <p className="sr-only" role="status">
            {t(`processing.stage.${stage}`)}
          </p>

          <div className={styles.overall}>
            <div className={styles.overallRow}>
              <label htmlFor="overall-progress">{t('processing.overall')}</label>
              <span className={styles.percent} aria-hidden="true">
                {Math.floor(overall * 100)}%
              </span>
            </div>
            <progress
              id="overall-progress"
              className={styles.meter}
              max={100}
              value={Math.floor(overall * 100)}
            />
          </div>

          <ol className={styles.stages}>
            {PROCESSING_STAGES.map((name, index) => {
              const state = stageState(name, stage);
              return (
                <li
                  key={name}
                  className={`${styles.stage} ${
                    state === 'done'
                      ? styles.stageDone
                      : state === 'current'
                        ? styles.stageCurrent
                        : styles.stagePending
                  }`}
                  aria-current={state === 'current' ? 'step' : undefined}
                >
                  <span className={styles.marker} aria-hidden="true">
                    {state === 'done' ? <CheckIcon size={16} /> : index + 1}
                  </span>
                  <span className={styles.stageName}>{t(`processing.stage.${name}`)}</span>
                  <span className={styles.stageState}>
                    {state === 'current' && name !== 'done'
                      ? `${Math.floor((progress?.fraction ?? 0) * 100)}%`
                      : t(`processing.state.${state}`)}
                  </span>
                </li>
              );
            })}
          </ol>

          {progress?.download && !loadedModel ? (
            <div className={styles.download}>
              <label htmlFor="download-progress">
                {t('processing.download', {
                  loaded: formatBytes(progress.download.loadedBytes),
                  total: formatBytes(progress.download.totalBytes),
                })}
              </label>
              <progress
                id="download-progress"
                className={styles.meter}
                max={100}
                value={Math.floor(progress.download.fraction * 100)}
              />
            </div>
          ) : null}

          <div className={styles.facts}>
            {resumed ? (
              <p>
                {t('processing.resumed', {
                  audio: resumed.audioBlocks,
                  transcribed: resumed.transcribedBlocks,
                  total: resumed.totalBlocks,
                })}
              </p>
            ) : null}
            {loadedModel ? (
              <p>
                {loadedModel.device === 'remote'
                  ? t('processing.device.remote', { service: loadedModel.service })
                  : loadedModel.device === 'webgpu'
                    ? t('processing.device.gpu')
                    : loadedModel.threads > 1
                      ? t('processing.device.cpu', { threads: loadedModel.threads })
                      : t('processing.device.cpuOne')}
              </p>
            ) : null}
            {language ? (
              <p>{t('processing.language', { language: languageName(language, locale) })}</p>
            ) : null}
            {audio ? (
              <p>
                {t('processing.audioDone', {
                  done: formatTimecode(audio.done),
                  total: formatTimecode(audio.total),
                })}
              </p>
            ) : null}
            <p>
              {t('processing.elapsed', {
                time: formatDuration(timing ? (now - timing.startedAt) / 1000 : 0),
              })}
            </p>
            {stage === 'score' && aiInfo ? <p>{aiInfo}</p> : null}
            {progress?.waitSeconds ? (
              <p role="status">
                {t('ai.wait', { provider: aiName, seconds: progress.waitSeconds })}
              </p>
            ) : null}
            {stage === 'transcribe' ? <EtaLine t={t} remaining={remaining} /> : null}
          </div>

          <p className="muted">{t('processing.keepOpen')}</p>

          <div className={styles.actions}>
            <button type="button" className="btn btn-secondary" onClick={pause}>
              {t('processing.pause')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setConfirmDiscard(true)}
            >
              {t('processing.cancel')}
            </button>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirmDiscard}
        title={t('processing.discardTitle')}
        message={t('processing.discardText')}
        confirmLabel={t('processing.discardConfirm')}
        danger
        onConfirm={discard}
        onCancel={() => setConfirmDiscard(false)}
      />
      <ConfirmDialog
        open={awaitingConsent !== null}
        title={t('processing.consent.title', { provider: serviceName })}
        message={t('processing.consent.text', { provider: serviceName })}
        confirmLabel={t('processing.consent.confirm')}
        onConfirm={() => void acceptRemoteAudio()}
        onCancel={() => setAwaitingConsent(null)}
      />
      {aiDialog}
    </div>
  );
}

function EtaLine({ t, remaining }: { t: TFunction; remaining: number | null }) {
  if (remaining === null) return <p>{t('processing.eta.calculating')}</p>;
  const time = approximateTime(remaining);
  if (time.kind === 'lessThanAMinute') return <p>{t('processing.eta.less')}</p>;
  if (time.kind === 'minutes')
    return <p>{t('processing.eta.minutes', { minutes: time.minutes })}</p>;
  return <p>{t('processing.eta.hours', { hours: time.hours, minutes: time.minutes })}</p>;
}

/** Dónde está el archivo: listo, o qué hace falta para volver a tenerlo (permiso, elegirlo de nuevo). */
function FileSource({
  t,
  status,
  forcePick,
  resumable,
  onReconnect,
  onPick,
}: {
  t: TFunction;
  status: ReturnType<typeof useVideoSource>['source']['status'];
  /** El archivo actual no sirve: hay que elegir otro aunque se haya podido abrir. */
  forcePick: boolean;
  /** El audio ya está guardado: no hace falta el archivo para seguir. */
  resumable: boolean;
  onReconnect: () => void;
  onPick: (file: File) => void;
}) {
  if (forcePick) {
    return (
      <div className={styles.picker}>
        <label className="field-label" htmlFor="processing-pick">
          {t('processing.pickAnother')}
        </label>
        <input
          id="processing-pick"
          className="field"
          type="file"
          accept={ACCEPT_MEDIA}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onPick(file);
          }}
        />
      </div>
    );
  }
  if (resumable) {
    return (
      <p className="muted" role="status">
        {t('processing.noFileNeeded')}
      </p>
    );
  }
  if (status === 'ready' || status === 'none') return null;
  if (status === 'loading') return <p role="status">{t('processing.findingFile')}</p>;
  if (status === 'needsPermission') {
    return (
      <div className={styles.picker}>
        <p>{t('video.needsPermission')}</p>
        <button type="button" className="btn btn-secondary" onClick={onReconnect}>
          {t('video.reconnect')}
        </button>
      </div>
    );
  }
  return (
    <div className={styles.picker}>
      <p>{t(`video.${status}`)}</p>
      <label className="field-label" htmlFor="processing-pick">
        {t('video.pick')}
      </label>
      <input
        id="processing-pick"
        className="field"
        type="file"
        accept={ACCEPT_MEDIA}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onPick(file);
        }}
      />
    </div>
  );
}

function FailureNotice({
  t,
  failure,
  service,
  detail,
  copied,
  onCopy,
  onLocal,
}: {
  t: TFunction;
  failure: ProcessingFailure;
  service?: LlmErrorKind;
  detail?: string;
  copied: 'idle' | 'ok' | 'failed';
  onCopy: () => void;
  onLocal: () => void;
}) {
  return (
    <div className={`${styles.notice} ${styles.noticeError}`} role="alert">
      <h2>{t('processing.failed.title')}</h2>
      {service ? (
        <p>
          <RichText text={t(`ai.error.${service}`)} />
        </p>
      ) : null}
      <p>
        <RichText text={t(`processing.failed.${failure}`)} />
      </p>
      {failure === 'cannotDecode' && detail ? (
        <p className="muted">{t('processing.failed.codec', { codec: detail })}</p>
      ) : null}
      <div className={styles.actions}>
        {failure === 'engineUnavailable' || failure === 'service' ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={onLocal}>
            {t('processing.useLocal')}
          </button>
        ) : null}
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCopy}>
          {t('processing.copyDetails')}
        </button>
      </div>
      {copied !== 'idle' ? (
        <p className="muted" role="status">
          {copied === 'ok' ? t('processing.copied') : t('processing.copyFailed')}
        </p>
      ) : null}
    </div>
  );
}
