import { useId, useState, type ChangeEvent, type FormEvent } from 'react';
import { ACCEPT_TRANSCRIPT, detectTranscriptFormat } from '@/core/files';
import { parseTranscript } from '@/core/transcript-parse';
import { useT } from '@/i18n/use-t';
import { AlertIcon } from './icons';
import { Dialog } from './Dialog';
import dialogStyles from './Dialog.module.css';

export type TranscriptSubmit = { text: string; fileName?: string };

type Props = {
  open: boolean;
  /** Ya hay una transcripción: avisa de que esto la reemplaza y rehace las ideas. */
  hasTranscript: boolean;
  busy: boolean;
  onSubmit: (value: TranscriptSubmit) => void;
  onCancel: () => void;
};

type ErrorCode = 'empty' | 'noTimings' | 'noCues' | 'read';

function Body({ hasTranscript, busy, onSubmit, onCancel }: Omit<Props, 'open'>) {
  const t = useT();
  const textId = useId();
  const fileId = useId();
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState<string | undefined>();
  const [error, setError] = useState<ErrorCode | null>(null);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setText(await file.text());
      setFileName(file.name);
      setError(null);
    } catch {
      setError('read');
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    // Se valida aquí, sin guardar nada: así un archivo equivocado no borra la transcripción ni las ideas actuales.
    const result = parseTranscript(text);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSubmit({ text, fileName });
  }

  const format = detectTranscriptFormat(text).toUpperCase();

  return (
    <form className={dialogStyles.form} onSubmit={submit}>
      <p className="muted">{t('transcriptImport.intro')}</p>
      {hasTranscript ? (
        <p className="notice" role="note">
          <span className="notice-icon">
            <AlertIcon size={20} />
          </span>
          <span className="notice-body">{t('transcriptImport.replaceWarning')}</span>
        </p>
      ) : null}

      <label className="field-label" htmlFor={fileId}>
        {t('transcriptImport.chooseFile')}
      </label>
      <input
        id={fileId}
        className="field"
        type="file"
        accept={ACCEPT_TRANSCRIPT}
        onChange={(event) => void chooseFile(event)}
      />

      <label className="field-label" htmlFor={textId}>
        {t('transcriptImport.textLabel')}
      </label>
      <textarea
        id={textId}
        className="field"
        value={text}
        placeholder={t('transcriptImport.placeholder')}
        spellCheck={false}
        onChange={(event) => {
          setText(event.target.value);
          setFileName(undefined);
          setError(null);
        }}
      />
      <p className="field-hint">
        {text.trim() === ''
          ? t('transcriptImport.empty')
          : t('transcriptImport.detected', { format })}
      </p>

      {error ? (
        <p className="notice notice-error" role="alert">
          <span className="notice-icon">
            <AlertIcon size={20} />
          </span>
          <span className="notice-body">
            {error === 'read'
              ? t('transcriptImport.error.generic', { details: fileName ?? '' })
              : t(`transcriptImport.error.${error}`)}
          </span>
        </p>
      ) : null}

      <div className={dialogStyles.actions}>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy || text.trim() === ''}>
          {busy ? t('transcriptImport.working') : t('transcriptImport.submit')}
        </button>
      </div>
    </form>
  );
}

/** Añade o cambia la transcripción de un proyecto. El contenido solo existe mientras está abierto. */
export function TranscriptImport({ open, ...body }: Props) {
  const t = useT();
  return (
    <Dialog open={open} title={t('transcriptImport.title')} onClose={body.onCancel}>
      {open ? <Body {...body} /> : null}
    </Dialog>
  );
}
