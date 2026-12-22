import { cropRect, cropTravel, moveCrop, type Size } from '@/core/crop';
import { CROP_RATIOS, type ClipEdits } from '@/core/types';
import { useT } from '@/i18n/use-t';
import styles from './Editor.module.css';
import { Segmented } from './Segmented';

type Crop = ClipEdits['crop'];

type Props = {
  crop: Crop;
  /** Tamaño del video, o null si el proyecto no tiene imagen. */
  picture: Size | null;
  onChange: (crop: Crop, gesture?: string) => void;
};

/**
 * Forma del clip y qué parte del video se ve.
 * TODO(después de la beta): "seguir al rostro". Necesita un detector de caras en el navegador y un encuadre que cambie con el
 * tiempo; hoy `crop.x` es un solo valor para todo el clip.
 */
export function FramePanel({ crop, picture, onChange }: Props) {
  const t = useT();
  const travel = picture && cropTravel(picture, crop.ratio);
  const contain = crop.mode === 'contain';
  const rect = picture && cropRect(picture, crop);
  const center = picture && rect ? (rect.x + rect.width / 2) / picture.width : 0.5;

  return (
    <div className={styles.controls}>
      <Segmented
        label={t('editor.frame.ratio')}
        value={crop.ratio}
        options={CROP_RATIOS.map((ratio) => ({ value: ratio, label: ratio }))}
        onChange={(ratio) => onChange({ ...crop, ratio })}
      />
      <Segmented
        label={t('editor.frame.mode')}
        value={contain ? 'contain' : 'fill'}
        options={[
          { value: 'fill', label: t('editor.frame.fill') },
          { value: 'contain', label: t('editor.frame.contain') },
        ]}
        onChange={(mode) =>
          onChange({
            ...crop,
            mode: mode === 'contain' ? 'contain' : crop.x === 0.5 ? 'center' : 'manual',
          })
        }
      />
      {!contain && picture ? (
        travel ? (
          <div className={styles.control}>
            <label className="field-label" htmlFor="crop-x">
              {t('editor.frame.position')}
            </label>
            <div className={styles.row}>
              <input
                id="crop-x"
                type="range"
                min={0}
                max={100}
                value={Math.round(((center - travel.min) / (travel.max - travel.min)) * 100)}
                aria-describedby="crop-hint"
                onChange={(event) => {
                  const fraction = Number(event.target.value) / 100;
                  const x = travel.min + fraction * (travel.max - travel.min);
                  onChange(moveCrop(crop, picture, x), 'crop-x');
                }}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={crop.mode === 'center'}
                onClick={() => onChange({ ...crop, mode: 'center', x: 0.5 })}
              >
                {t('editor.frame.center')}
              </button>
            </div>
            <p id="crop-hint" className="field-hint">
              {t('editor.frame.hint')}
            </p>
          </div>
        ) : (
          <p className="field-hint">{t('editor.frame.noTravel')}</p>
        )
      ) : null}
    </div>
  );
}
