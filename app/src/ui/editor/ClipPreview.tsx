import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type RefObject,
} from 'react';
import { useStore } from 'zustand/react';
import { cueAt, type CaptionCue } from '@/core/captions';
import { HOOK_SECONDS, OUTPUT_SIZES } from '@/core/clip';
import { cropRect, cropTravel, panCrop, type Size } from '@/core/crop';
import type { ClipEdits } from '@/core/types';
import { useT } from '@/i18n/use-t';
import type { EditorClock } from './clock';
import styles from './Editor.module.css';

type Crop = ClipEdits['crop'];

type Props = {
  videoRef: RefObject<HTMLVideoElement | null>;
  clock: EditorClock;
  /** URL local del video o del audio, si está disponible. */
  url: string | undefined;
  /** Tamaño de la imagen, o null si no hay (audio o solo transcripción). */
  picture: Size | null;
  onPicture: (size: Size) => void;
  edits: ClipEdits;
  cues: readonly CaptionCue[];
  onCrop: (crop: Crop, gesture: string) => void;
};

const percent = (fraction: number) => `${fraction * 100}%`;
/** Una medida del cuadro de salida (1080 de ancho) llevada al tamaño en pantalla del marco. */
const frameUnits = (pixels: number) => `${pixels / 10.8}cqw`;

/** El fondo de "ver todo el video": el mismo cuadro, ampliado y muy desenfocado. */
function BlurredBackdrop({
  videoRef,
  clock,
  ratio,
}: Pick<Props, 'videoRef' | 'clock'> & { ratio: Crop['ratio'] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const video = videoRef.current;
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!video || !canvas || !context) return;
    const draw = () => {
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth === 0) return;
      const size = { width: video.videoWidth, height: video.videoHeight };
      const from = cropRect(size, { mode: 'center', x: 0.5, ratio });
      context.drawImage(
        video,
        from.x,
        from.y,
        from.width,
        from.height,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    };
    draw();
    const unsubscribe = clock.subscribe(draw);
    video.addEventListener('seeked', draw);
    video.addEventListener('loadeddata', draw);
    return () => {
      unsubscribe();
      video.removeEventListener('seeked', draw);
      video.removeEventListener('loadeddata', draw);
    };
  }, [videoRef, clock, ratio]);
  // Con tan pocos píxeles el desenfoque sale casi gratis.
  return <canvas ref={ref} className={styles.backdrop} width={54} height={96} aria-hidden="true" />;
}

function CaptionOverlay({
  clock,
  cues,
  captions,
}: Pick<Props, 'clock' | 'cues'> & { captions: ClipEdits['captions'] }) {
  const cue = useStore(clock, (state) => cueAt(cues, state.time));
  // Posición, dentro del subtítulo, de la última palabra que empezó a sonar.
  const spoken = useStore(clock, (state) =>
    cue ? cue.lines.flat().findLastIndex((word) => word.start <= state.time) : -1,
  );
  if (!cue) return null;
  const order = cue.lines.flat();
  return (
    <div
      className={styles.caption}
      data-style={captions.style}
      style={{
        top: percent(captions.position),
        transform: `translateY(-${percent(captions.position)})`,
        fontSize: frameUnits(captions.fontSize * cue.scale),
      }}
    >
      {cue.lines.map((line, row) => (
        <div key={row}>
          {line.map((word, column) => {
            const position = order.indexOf(word);
            const lit =
              captions.style === 'highlight'
                ? position === spoken
                : captions.style === 'karaoke' && position <= spoken;
            return (
              <span key={column} data-lit={lit ? 'true' : undefined}>
                {column > 0 ? ' ' : ''}
                {word.text}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function HookOverlay({ clock, start, text }: { clock: EditorClock; start: number; text: string }) {
  const visible = useStore(
    clock,
    (state) => state.time >= start - 0.01 && state.time < start + HOOK_SECONDS,
  );
  return visible ? <p className={styles.hookText}>{text}</p> : null;
}

/** El clip tal como va a salir: encuadre, subtítulos y gancho, a escala. */
export function ClipPreview({
  videoRef,
  clock,
  url,
  picture,
  onPicture,
  edits,
  cues,
  onCrop,
}: Props) {
  const t = useT();
  const { crop } = edits;
  const [failed, setFailed] = useState<string | null>(null);
  const drag = useRef<{ x: number; crop: Crop; gesture: string } | null>(null);
  const drags = useRef(0);

  const output = OUTPUT_SIZES[crop.ratio];
  const contain = crop.mode === 'contain';
  const canPan = picture !== null && !contain && cropTravel(picture, crop.ratio) !== null;

  // El video se dibuja entero y el marco recorta: el rectángulo visible es el mismo que usará la exportación.
  let videoStyle: CSSProperties = {};
  if (picture && !contain) {
    const rect = cropRect(picture, crop);
    videoStyle = {
      width: percent(picture.width / rect.width),
      height: percent(picture.height / rect.height),
      left: percent(-rect.x / rect.width),
      top: percent(-rect.y / rect.height),
    };
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!canPan || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drags.current += 1;
    drag.current = { x: event.clientX, crop, gesture: `drag-crop-${drags.current}` };
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const from = drag.current;
    if (!from || !picture) return;
    const moved = (event.clientX - from.x) / event.currentTarget.clientWidth;
    if (moved !== 0) onCrop(panCrop(from.crop, picture, moved), from.gesture);
  }
  const endDrag = () => {
    drag.current = null;
  };

  return (
    <div className={styles.previewBox}>
      {/* Los colores de los subtítulos son los del clip, no los de la interfaz: siempre los del tema oscuro. */}
      <div
        className={styles.frame}
        data-theme="dark"
        data-pan={canPan ? 'true' : undefined}
        style={{ '--ratio': output.width / output.height } as CSSProperties}
        role="group"
        aria-label={t('editor.preview.label')}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {url && picture && contain ? (
          <BlurredBackdrop videoRef={videoRef} clock={clock} ratio={crop.ratio} />
        ) : null}
        {url ? (
          // Los subtítulos van dibujados encima (son parte del clip), no como pista del video.
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video
            ref={videoRef}
            className={styles.video}
            data-contain={contain ? 'true' : undefined}
            style={videoStyle}
            src={url}
            playsInline
            preload="auto"
            aria-label={t('video.label')}
            onLoadedMetadata={(event) => {
              const video = event.currentTarget;
              setFailed(null);
              video.currentTime = clock.getState().time;
              if (video.videoWidth > 0)
                onPicture({ width: video.videoWidth, height: video.videoHeight });
            }}
            onPause={() => clock.setState({ playing: false })}
            onError={() => setFailed(url)}
          />
        ) : null}
        {!url || !picture ? (
          <p className={styles.noPicture}>
            {t(url ? 'editor.preview.audioOnly' : 'editor.preview.noVideo')}
          </p>
        ) : null}
        <CaptionOverlay clock={clock} cues={cues} captions={edits.captions} />
        {edits.hookText?.trim() ? (
          <HookOverlay clock={clock} start={edits.start} text={edits.hookText} />
        ) : null}
      </div>
      {url !== undefined && failed === url ? (
        <p role="alert" className={styles.error}>
          {t('video.error')}
        </p>
      ) : null}
    </div>
  );
}
