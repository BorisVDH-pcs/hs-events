import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './extras.css';

const HOUR = 3_600_000;
const BANNER_MS = 4200;
const COUNT = 10;

/** Whether a running game is in its last hour. Draws again when that begins. */
export function useFinalHour(endsAt, active) {
  const [, tick] = useState(0);
  const left = active && endsAt ? Date.parse(endsAt) - Date.now() : null;
  useEffect(() => {
    if (left == null || left <= HOUR) return undefined;
    const id = setTimeout(() => tick((n) => n + 1), Math.min(2 ** 31 - 1, left - HOUR + 20));
    return () => clearTimeout(id);
  });
  return left != null && left > 0 && left <= HOUR;
}

/**
 * The last hour of a game with a clock: said once when it begins in front of
 * us, and its last ten seconds counted down over the page. The glow and the
 * red clock are the game's own (extras.css, .final-hour).
 */
export default function FinalHour({ on, endsAt }) {
  const was = useRef(on);
  const [banner, setBanner] = useState(false);
  useEffect(() => {
    if (on && !was.current) setBanner(true);
    was.current = on;
  }, [on]);
  useEffect(() => {
    if (!banner) return undefined;
    const id = setTimeout(() => setBanner(false), BANNER_MS);
    return () => clearTimeout(id);
  }, [banner]);

  const [count, setCount] = useState(null);
  useEffect(() => {
    if (!on) { setCount(null); return undefined; }
    let id = 0;
    const go = () => {
      const left = Date.parse(endsAt) - Date.now();
      const n = Math.ceil(left / 1000);
      setCount(n <= COUNT && n > 0 ? n : null);
      if (left > 0) id = setTimeout(go, n > COUNT ? Math.min(2 ** 31 - 1, left - COUNT * 1000 + 5) : (left % 1000) + 5);
    };
    go();
    return () => clearTimeout(id);
  }, [on, endsAt]);

  return createPortal(
    <>
      {count != null
        ? <div className="last-count" role="timer" aria-label={`${count} seconds left`}><strong key={count}>{count}</strong></div>
        : banner && (
          <div className="lead-banner hour" role="status">
            <div><span className="shine" aria-hidden="true" /><small>One hour left</small><strong>Final hour!</strong></div>
          </div>
        )}
    </>,
    document.body,
  );
}
