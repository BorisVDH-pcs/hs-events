import { useEffect, useState } from 'react';
import './kit.css';

/* What the celebrations share. */

/**
 * How far along a list of moments we are, each in ms from when it was turned
 * on: -1 before the first, 0 from the first on, and so on.
 */
export function useSteps(times, on = true) {
  const [step, setStep] = useState(-1);
  const key = times.join();
  useEffect(() => {
    setStep(-1);
    if (!on) return undefined;
    const ids = key.split(',').map((ms, i) => setTimeout(() => setStep(i), Number(ms)));
    return () => ids.forEach(clearTimeout);
  }, [key, on]);
  return step;
}

const COLOURS = ['#f2c14e', '#fff', '#ff9f43', '#64b5ff', '#4cd97b', '#ff7ab8'];
/** The same numbers every time, so a redraw does not throw it again. */
const random = (i, k) => { const s = Math.sin(i * 91.7 + k * 13.3) * 9973.1; return s - Math.floor(s); };

/** Confetti from one point, the middle of whatever it is in. `far` is how wide. */
export function Confetti({ n = 60, far = 1, gold = false }) {
  return (
    <span className="confetti" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const a = random(i, 1) * Math.PI * 2;
        const d = (70 + random(i, 2) * 190) * far;
        return (
          <i
            key={i}
            style={{
              '--x': `${Math.cos(a) * d}px`, '--y': `${Math.sin(a) * d * 0.8 - 50 * far}px`,
              '--f': `${(120 + random(i, 3) * 160) * far}px`, '--r': `${random(i, 4) * 900 - 450}deg`,
              '--t': `${random(i, 5) * 140}ms`, '--w': `${5 + random(i, 6) * 6}px`,
              background: COLOURS[i % (gold ? 3 : 6)],
            }}
          />
        );
      })}
    </span>
  );
}

/** Keeps the page behind a full screen show from scrolling under a finger. */
export function useStillPage(on = true) {
  useEffect(() => {
    if (!on) return undefined;
    const { overflow } = document.documentElement.style;
    document.documentElement.style.overflow = 'hidden';
    return () => { document.documentElement.style.overflow = overflow; };
  }, [on]);
}

/** Esc does `fn`, before anything under the show hears it. */
export function useEscape(fn) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      fn();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [fn]);
}
