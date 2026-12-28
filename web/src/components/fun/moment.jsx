import { useEffect, useRef } from 'react';
import '../regions/moments.css';

/* The card that tells a moment, as region bingo began it (regions/moments.css). */

const SPARKS = Array.from({ length: 30 }, (_, i) => ({
  '--a': `${(i * 137.5) % 360}deg`, '--d': `${90 + ((i * 53) % 110)}px`,
  '--t': `${(i % 6) * 35}ms`, '--s': `${4 + (i % 4) * 2}px`,
}));

/** The sparks that fly off a medal. */
export const Burst = () => <span className="moment-burst">{SPARKS.map((s, i) => <i key={i} style={s} />)}</span>;

/**
 * How a moment leaves: by itself after `ms`, or, when that is null, once it is
 * answered. Esc closes a `big` one and nothing under it, so it is taken before
 * the sheet and the board hear it. Answers what closes it.
 */
export function useLeaving(onDone, ms, big) {
  const close = useRef(onDone);
  close.current = onDone;
  useEffect(() => {
    if (ms == null) return undefined;
    const id = setTimeout(() => close.current(), ms);
    return () => clearTimeout(id);
  }, [ms]);
  useEffect(() => {
    if (!big) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [big]);
  return () => close.current();
}
