import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './extras.css';

const BANNER_MS = 3600;

/**
 * My team went from behind to the front: [name | null, done]. `score` says how
 * far a row is, so that nobody leads a game that has not begun.
 */
export function useLead({ standings, myTeamId, scope, live, score }) {
  const mark = useRef(null);
  const far = useRef(score);
  far.current = score;
  const [lead, setLead] = useState(null);
  useEffect(() => {
    const mine = standings.find((s) => s.team_id === myTeamId);
    const was = mark.current;
    const first = mine?.place === 1 && far.current(mine) > 0;
    mark.current = { scope, live, first };
    if (!was || was.scope !== scope || !live) { setLead(null); return; }
    if (first && !was.first) setLead(mine.team_name);
    else if (!first) setLead(null);
  }, [standings, myTeamId, scope, live]);
  return [lead, useCallback(() => setLead(null), [])];
}

/** The banner that sweeps by. It takes no presses, so nobody has to wait for it. */
export function LeadBanner({ name, onDone }) {
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const id = setTimeout(() => done.current(), BANNER_MS);
    return () => clearTimeout(id);
  }, []);
  return createPortal(
    <div className="lead-banner" role="status">
      <div>
        <span className="shine" aria-hidden="true" />
        <small>{name}</small>
        <strong>You take the lead!</strong>
      </div>
    </div>,
    document.body,
  );
}

/** Rows of a list that glide to their new place when the order changes. Goes on the <ol>; each <li> has a data-row. */
export function useGlide(order) {
  const list = useRef(null);
  const tops = useRef(new Map());
  const key = order.join();
  useLayoutEffect(() => {
    const now = new Map();
    for (const li of list.current?.children ?? []) {
      now.set(li.dataset.row, li.offsetTop);
      const moved = (tops.current.get(li.dataset.row) ?? li.offsetTop) - li.offsetTop;
      if (!moved || window.matchMedia('(prefers-reduced-motion: reduce)').matches) continue;
      li.animate([
        { transform: `translateY(${moved}px)`, zIndex: moved > 0 ? 2 : 1 },
        { transform: 'none', zIndex: moved > 0 ? 2 : 1 },
      ], { duration: 900, easing: 'cubic-bezier(.32,.72,0,1)' });
      if (moved > 0) li.animate([{ background: 'rgba(242,193,78,.4)' }, { background: 'transparent' }], { duration: 1800 });
    }
    tops.current = now;
  }, [key]);
  return list;
}
