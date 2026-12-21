import { useEffect, useRef, useState } from 'react';
import { canRememberFiles, handleFromDropItem, pickFileWithHandle } from '@/ui/lib/file-access';
import styles from '@/ui/pages/App.module.css';

type Props = {
  accept: string;
  title: string;
  hint: string;
  buttonLabel: string;
  onFile: (file: File, handle?: FileSystemFileHandle) => void;
};

/** Zona para arrastrar un archivo o elegirlo con un botón (que también se maneja con teclado). */
export function DropZone({ accept, title, hint, buttonLabel, onFile }: Props) {
  const zone = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const onFileRef = useRef(onFile);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    onFileRef.current = onFile;
  });

  // Los eventos de arrastre se registran a mano (no como props de JSX): así la zona no es un `div`
  // interactivo para los lectores de pantalla; el control accesible es el botón de abajo.
  useEffect(() => {
    const element = zone.current;
    if (!element) return;

    const onOver = (event: DragEvent) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      setDragging(true);
    };
    const onLeave = (event: DragEvent) => {
      if (!element.contains(event.relatedTarget as Node | null)) setDragging(false);
    };
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      setDragging(false);
      const file = event.dataTransfer?.files[0];
      if (!file) return;
      // La llamada empieza ya, dentro del evento: después el navegador invalida el elemento.
      const handle = handleFromDropItem(event.dataTransfer?.items[0]);
      void handle.then((found) => onFileRef.current(file, found));
    };

    element.addEventListener('dragover', onOver);
    element.addEventListener('dragleave', onLeave);
    element.addEventListener('drop', onDrop);
    return () => {
      element.removeEventListener('dragover', onOver);
      element.removeEventListener('dragleave', onLeave);
      element.removeEventListener('drop', onDrop);
    };
  }, []);

  async function choose() {
    if (canRememberFiles()) {
      try {
        const picked = await pickFileWithHandle();
        if (picked) onFile(picked.file, picked.handle);
        return;
      } catch {
        // Si el selector moderno falla, se usa el normal.
      }
    }
    input.current?.click();
  }

  return (
    <div ref={zone} className={`${styles.dropzone} ${dragging ? styles.dropzoneActive : ''}`}>
      <p className={styles.dropTitle}>{title}</p>
      <p className="muted">{hint}</p>
      <button type="button" className="btn btn-secondary" onClick={() => void choose()}>
        {buttonLabel}
      </button>
      <input
        ref={input}
        hidden
        type="file"
        accept={accept}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = ''; // permite elegir el mismo archivo otra vez
        }}
      />
    </div>
  );
}
