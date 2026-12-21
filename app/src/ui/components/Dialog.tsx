import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useT } from '@/i18n/use-t';
import styles from './Dialog.module.css';

type DialogProps = { open: boolean; title: string; onClose: () => void; children: ReactNode };

/**
 * Diálogo modal con el elemento nativo <dialog>: el navegador se encarga de atrapar el foco, cerrar con
 * Escape y devolver el foco a quien lo abrió. `onClose` puede dispararse más de una vez: hazla idempotente.
 */
export function Dialog({ open, title, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} className={styles.dialog} aria-labelledby={titleId} onClose={onClose}>
      <div className={styles.body}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}

type ConfirmProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Confirmación. El foco inicial cae en "Cancelar", para que Enter no confirme algo destructivo por error. */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: ConfirmProps) {
  const t = useT();
  return (
    <Dialog open={open} title={title} onClose={onCancel}>
      <p className="muted">{message}</p>
      <div className={styles.actions}>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

type PromptProps = {
  open: boolean;
  title: string;
  label: string;
  initialValue: string;
  confirmLabel: string;
  onSubmit: (value: string) => void;
  onCancel: () => void;
};

function PromptBody({
  label,
  initialValue,
  confirmLabel,
  onSubmit,
  onCancel,
}: Omit<PromptProps, 'open' | 'title'>) {
  const t = useT();
  const [value, setValue] = useState(initialValue);
  const inputId = useId();

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = value.trim();
    if (trimmed !== '') onSubmit(trimmed);
  }

  return (
    <form onSubmit={submit}>
      <label className="field-label" htmlFor={inputId}>
        {label}
      </label>
      <input
        id={inputId}
        className="field"
        value={value}
        maxLength={200}
        required
        onChange={(event) => setValue(event.target.value)}
      />
      <div className={styles.actions}>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn btn-primary" disabled={value.trim() === ''}>
          {confirmLabel}
        </button>
      </div>
    </form>
  );
}

/** Pide un texto. El contenido solo existe mientras está abierto, así el campo parte siempre del valor inicial. */
export function PromptDialog({ open, title, ...body }: PromptProps) {
  return (
    <Dialog open={open} title={title} onClose={body.onCancel}>
      {open ? <PromptBody {...body} /> : null}
    </Dialog>
  );
}
