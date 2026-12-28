import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { sinceText } from '../../lib/away.js';
import { ordinal } from '../../lib/history.js';
import { markerColor } from '../../lib/snakes.js';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion.js';
import TileIcon from '../TileIcon.jsx';
import { useEscape, useSteps, useStillPage } from './kit.jsx';
import './away.css';

const RUN_MS = 1300;
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * "While you were away": the tiles the team finished, then the standings
 * running from where they were to where they are, and what came of it
 * (lib/away.js). Nothing on it waits for the show: it can be closed at once.
 */
export default function Away({ recap, onOpen, onClose }) {
  const {
    gameName, team, since, unit, count: finished, got, race, from, to, behind, inGame,
  } = recap;
  const still = usePrefersReducedMotion();
  const base = still ? 0 : 500 + got.length * 420;
  const step = useSteps(still ? [0, 0, 0] : [base, base + 500, base + 500 + RUN_MS + 300]);
  const box = useRef(null);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  useEscape(onClose);
  useStillPage();

  const up = to < from;
  const down = to > from;
  const top = Math.max(1, ...race.map((r) => Math.max(r.was, r.now)));
  return createPortal(
    <div className="away">
      <div className="away-card" role="dialog" aria-modal="true" aria-labelledby="away-title" tabIndex={-1} ref={box}>
        <p className="away-when">{gameName} · {sinceText(since)}</p>
        <h2 id="away-title">While you were away</h2>
        <p className="away-count">
          {finished > 0 ? <>{team} finished <b>{finished}</b> {finished === 1 ? 'tile' : 'tiles'}</> : `${team} finished no tiles`}
        </p>
        {got.length > 0 && (
          <ul className="away-got">
            {got.map((t, i) => (
              <li key={t.id} style={{ '--i': i }}>
                <span><TileIcon slug={t.icon} fallback={<b>{t.name?.[0] ?? '✓'}</b>} /></span>
                <strong>{t.name}</strong>
              </li>
            ))}
          </ul>
        )}
        <ol className={`away-race${step >= 0 ? ' in' : ''}`} style={{ '--n': race.length }}>
          {race.map((r) => <Row key={r.id} r={r} top={top} run={step >= 1} told={step >= 2} still={still} />)}
        </ol>
        <div className="away-out">
          <div className={step >= 2 ? 'in' : undefined}>
            <strong className={down ? 'down' : undefined}>
              {up ? `Up to ${ordinal(to)} place!` : down ? `Down to ${ordinal(to)} place` : `Still ${ordinal(to)}`}
            </strong>
            <span>
              {behind ? `${count(behind.by, unit)} behind ${ordinal(behind.place)} place.`
                : race.length > 1 ? 'Nobody is ahead of you.' : ''}
            </span>
          </div>
          {inGame ? <button type="button" onClick={onClose}>Back to the board</button> : (
            <>
              <button type="button" onClick={onOpen}>Open the board</button>
              <button type="button" className="ghost" onClick={onClose}>Close</button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Row({ r, top, run, told, still }) {
  const n = useCount(r.was, r.now, run, still);
  const moved = r.from - r.to;
  return (
    <li className={r.mine ? 'mine' : undefined} style={{ '--row': run ? r.row : r.wasRow }}>
      <b className="away-place">{told ? r.to : r.from}</b>
      <span className="away-team">
        {r.name}
        {told && moved !== 0 && r.mine && <i className={moved > 0 ? 'up' : 'down'}>{moved > 0 ? '▲' : '▼'} {Math.abs(moved)}</i>}
      </span>
      <span className="away-n">{n}</span>
      <span className="away-bar"><i style={{ width: `${(100 * (run ? r.now : r.was)) / top}%`, background: markerColor(r.slot) }} /></span>
    </li>
  );
}

/** Counts from one number to the other once `on`. */
function useCount(from, to, on, still) {
  const [n, setN] = useState(from);
  useEffect(() => {
    if (!on) return undefined;
    if (still || from === to) { setN(to); return undefined; }
    const t0 = performance.now();
    let id = 0;
    const go = () => {
      const p = Math.min(1, (performance.now() - t0) / RUN_MS);
      setN(Math.round(from + (to - from) * (1 - (1 - p) ** 3)));
      if (p < 1) id = requestAnimationFrame(go);
    };
    id = requestAnimationFrame(go);
    return () => cancelAnimationFrame(id);
  }, [on, from, to, still]);
  return n;
}
