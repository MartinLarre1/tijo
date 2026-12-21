import { useT } from '@/i18n/use-t';
import styles from '@/ui/pages/Ideas.module.css';
import { Dialog } from './Dialog';

type Props = { open: boolean; onClose: () => void };

/** Las letras son las mismas en todos los idiomas; lo que cambia es la descripción (y el nombre de Espacio). */
const SHORTCUTS = [
  { key: 'J', text: 'shortcuts.next' },
  { key: 'K', text: 'shortcuts.prev' },
  { key: 'space', text: 'shortcuts.play' },
  { key: 'F', text: 'shortcuts.favorite' },
  { key: 'E', text: 'shortcuts.export' },
  { key: 'D', text: 'shortcuts.discard' },
  { key: '?', text: 'shortcuts.help' },
] as const;

export function ShortcutsDialog({ open, onClose }: Props) {
  const t = useT();
  return (
    <Dialog open={open} title={t('shortcuts.title')} onClose={onClose}>
      <p className="muted">{t('shortcuts.intro')}</p>
      <dl className={styles.shortcutList}>
        {SHORTCUTS.map((shortcut) => (
          <div key={shortcut.text} className={styles.shortcutRow}>
            <dt>
              <kbd>{shortcut.key === 'space' ? t('shortcuts.spaceKey') : shortcut.key}</kbd>
            </dt>
            <dd>{t(shortcut.text)}</dd>
          </div>
        ))}
      </dl>
      <div className={styles.dialogActions}>
        <button type="button" className="btn btn-primary" onClick={onClose}>
          {t('shortcuts.close')}
        </button>
      </div>
    </Dialog>
  );
}
