import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useStore } from 'zustand/react';
import type { ClipRange } from '@/core/clip';
import type { EditorClock } from './clock';

export type ClipPlayer = {
  play: () => void;
  pause: () => void;
  toggle: () => void;
  /** Va a un instante, dentro o fuera del clip. */
  seek: (time: number) => void;
};

/**
 * Reproduce el clip, y solo el clip: arranca en su inicio y se detiene en su final. Sin video a mano (proyectos de
 * solo transcripción) el reloj avanza igual, así se pueden revisar los subtítulos a su ritmo.
 */
export function useClipPlayer(
  videoRef: RefObject<HTMLVideoElement | null>,
  clock: EditorClock,
  range: ClipRange,
  duration: number,
): ClipPlayer {
  const playing = useStore(clock, (state) => state.playing);
  const rangeRef = useRef(range);
  useEffect(() => {
    rangeRef.current = range;
  }, [range]);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const video = videoRef.current;
      const elapsed = Math.max(0, now - last) / 1000;
      last = now;
      const time = video ? video.currentTime : clock.getState().time + elapsed;
      const { end } = rangeRef.current;
      if (time >= end) {
        video?.pause();
        clock.setState({ time: end, playing: false });
        return;
      }
      clock.setState({ time });
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, clock, videoRef]);

  return useMemo(() => {
    const pause = () => {
      videoRef.current?.pause();
      clock.setState({ playing: false });
    };
    const play = () => {
      const { time } = clock.getState();
      const { start, end } = rangeRef.current;
      const from = time >= start && time < end - 0.05 ? time : start;
      const video = videoRef.current;
      if (video) {
        video.currentTime = from;
        // El navegador puede negarse (archivo dañado, formato que no abre): el botón vuelve a "Reproducir".
        video.play().catch(() => clock.setState({ playing: false }));
      }
      clock.setState({ time: from, playing: true });
    };
    return {
      play,
      pause,
      toggle: () => (clock.getState().playing ? pause() : play()),
      seek: (time) => {
        const next = Math.min(Math.max(0, time), duration);
        const { start, end } = rangeRef.current;
        if (next < start || next >= end) pause();
        if (videoRef.current) videoRef.current.currentTime = next;
        clock.setState({ time: next });
      },
    };
  }, [clock, videoRef, duration]);
}
