import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Podium from '../Podium.jsx';
import TileIcon from '../TileIcon.jsx';
import { useEscape, useStillPage } from './kit.jsx';
import './show.css';

/* One name after the other, and then time to read them all. */
const FIRST_MS = 1750;
const EACH_MS = 1700;
const READ_MS = 3450;
const HEROES_MS = 5200;

/**
 * The awards of a finished event on one page, the names filling in one by
 * one, then the hero of each team and the winner. It goes on by itself, and a
 * press goes on now. Quiet on purpose: names fade in, and nothing flies.
 *
 *   awards, heroes   awardsView(), in the order they are told
 *   headline         who won
 *   podium           rows for Podium, or none
 *   onDone           closes it
 */
export default function AwardsShow({ title, awards, heroes, headline, podium, onDone }) {
  const acts = useMemo(() => ['awards', ...(heroes.length > 1 ? ['heroes'] : []), 'end'], [heroes]);
  const [n, setN] = useState(0);
  const [told, setTold] = useState(0); // how many awards have their name
  const act = acts[n];
  const last = n === acts.length - 1;
  const ms = act === 'awards' ? FIRST_MS + (awards.length - 1) * EACH_MS + READ_MS : HEROES_MS;

  const on = useCallback(() => setN((k) => Math.min(acts.length - 1, k + 1)), [acts]);
  // The first press fills in the names that are still to come.
  const press = () => { if (act === 'awards' && told < awards.length) setTold(awards.length); else on(); };

  useEffect(() => {
    if (told >= awards.length) return undefined;
    const id = setTimeout(() => setTold((k) => k + 1), told ? EACH_MS : FIRST_MS);
    return () => clearTimeout(id);
  }, [told, awards]);
  useEffect(() => {
    if (last) return undefined;
    const id = setTimeout(on, ms);
    return () => clearTimeout(id);
  }, [n, last, ms, on]);

  useEscape(onDone);
  useStillPage();

  return createPortal(
    // The buttons do the same for a keyboard.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      className="show" role="dialog" aria-modal="true" aria-label={`The awards of ${title}`}
      onClick={last ? undefined : press}
    >
      <Light />
      <div className="show-top">
        <span className="show-bars" aria-hidden="true">
          {acts.map((a, i) => <i key={a} className={last || i < n ? 'full' : i === n ? 'now' : ''} style={{ '--ms': `${ms}ms` }}><b /></i>)}
        </span>
        <small>{title}</small>
        <button type="button" className="show-close" aria-label="Close" onClick={(e) => { e.stopPropagation(); onDone(); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <div className="show-play" aria-live="polite">
        {act === 'awards' && (
          <div className="show-all">
            <h2>The awards</h2>
            <ul>{awards.map((a, i) => <Award key={a.key} a={a} told={i < told} />)}</ul>
          </div>
        )}
        {act === 'heroes' && (
          <div className="show-heroes">
            <h2>Hero of each team</h2>
            <ul className={heroes.length > 5 ? 'many' : undefined}>
              {heroes.map((h, i) => (
                <li key={h.teamId} className={h.mine ? 'mine' : undefined} style={{ '--i': i }}>
                  <span>{h.team}</span><strong>{h.mine ? 'You!' : h.who}</strong><small>{h.detail}</small>
                </li>
              ))}
            </ul>
          </div>
        )}
        {act === 'end' && (
          <div className={`show-end${podium.length ? '' : ' plain'}`}>
            <h2>{headline}</h2>
            {podium.length > 0 && <Podium rows={podium} empty="–" />}
            <button type="button" onClick={onDone}>See all results</button>
          </div>
        )}
      </div>
      {!last && <button type="button" className="show-next" onClick={(e) => { e.stopPropagation(); press(); }}>Next</button>}
    </div>,
    document.body,
  );
}

/** One award: what it is for, until its name is told. */
function Award({ a, told }) {
  const who = a.mine && !a.shared ? 'You!' : a.who;
  return (
    <li className={`${told ? 'told' : ''}${a.mine ? ' mine' : ''}`}>
      <span className="show-art"><TileIcon slug={a.art} fallback={<span>{a.icon}</span>} /></span>
      <div>
        <h3>{a.title}</h3>
        {told
          // A long or shared name gets smaller, not cut off.
          ? <><strong style={{ '--long': Math.max(1, who.length / 13) }}>{who}</strong><small>{a.detail}</small></>
          : <p>{a.what}</p>}
      </div>
    </li>
  );
}

/** The same numbers every time, so a redraw does not move the specks. */
const random = (i, k) => { const s = Math.sin(i * 91.7 + k * 13.3) * 9973.1; return s - Math.floor(s); };
const SPECKS = Array.from({ length: 26 }, (_, i) => ({
  left: `${4 + random(i, 1) * 92}%`, top: `${12 + random(i, 2) * 84}%`,
  '--s': `${2 + random(i, 3) ** 2 * 5}px`, '--o': 0.25 + random(i, 4) * 0.45,
  '--d': `${9 + random(i, 5) * 9}s`, '--w': `${-random(i, 6) * 18}s`, '--x': `${random(i, 7) * 50 - 25}px`,
}));

/** What is behind it: a warm light from above, and specks of gold drifting up through it. */
function Light() {
  return (
    <div className="show-light" aria-hidden="true">
      <i className="glow" /><i className="pool" />
      {SPECKS.map((style, i) => <b key={i} style={style} />)}
    </div>
  );
}
