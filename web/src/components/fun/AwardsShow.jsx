import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Podium from '../Podium.jsx';
import TileIcon from '../TileIcon.jsx';
import { Confetti, useEscape, useSteps, useStillPage } from './kit.jsx';
import './show.css';

const CURTAIN_MS = 2700;
const AWARD_MS = 5200;
const HEROES_MS = 5200;

/**
 * The awards of a finished event, one by one behind a curtain, then the hero
 * of each team and the winner. It goes on by itself, and a press goes on now.
 *
 *   awards, heroes   awardsView(), in the order they are told
 *   names            who the names roll through before one stays
 *   headline         who won
 *   podium           rows for Podium, or none
 *   onDone           closes it
 */
export default function AwardsShow({ title, awards, heroes, names, headline, podium, onDone }) {
  const acts = useMemo(() => [
    ...awards.map((a) => ({ kind: 'award', a })),
    ...(heroes.length > 1 ? [{ kind: 'heroes' }] : []),
    { kind: 'end' },
  ], [awards, heroes]);
  const last = acts.length - 1;
  const [n, setN] = useState(-1); // -1 is the curtain
  const next = useCallback(() => setN((k) => Math.min(last, k + 1)), [last]);
  const act = acts[n] ?? null;

  useEffect(() => {
    if (n >= last) return undefined;
    const id = setTimeout(next, n < 0 ? CURTAIN_MS : acts[n].kind === 'heroes' ? HEROES_MS : AWARD_MS);
    return () => clearTimeout(id);
  }, [n, last, acts, next]);

  useEscape(onDone);
  useStillPage();

  return createPortal(
    // The buttons do the same for a keyboard.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      className={`show${n >= 0 ? ' open' : ''}`} role="dialog" aria-modal="true" aria-label={`The awards of ${title}`}
      onClick={n < last ? next : undefined}
    >
      <i className="show-light a" /><i className="show-light b" /><i className="show-floor" />
      <div className="show-play" aria-live="polite">
        {act?.kind === 'award' && <Award key={n} a={act.a} names={names} />}
        {act?.kind === 'heroes' && (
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
        {act?.kind === 'end' && (
          <div className={`show-end${podium.length ? '' : ' plain'}`}>
            <Confetti n={90} far={1.35} />
            <h2>{headline}</h2>
            {podium.length > 0 && <Podium rows={podium} empty="–" />}
            <button type="button" onClick={onDone}>See all results</button>
          </div>
        )}
      </div>
      <i className="show-curtain left" /><i className="show-curtain right" />
      <div className="show-title" aria-hidden={n >= 0}><small>{title}</small><strong>The awards</strong></div>
      {n < last && (
        <div className="show-foot">
          <span aria-hidden="true">{acts.map((_, i) => <i key={i} className={i <= n ? 'on' : ''} />)}</span>
          <button type="button" className="link" onClick={(e) => { e.stopPropagation(); next(); }}>Tap to go on</button>
        </div>
      )}
      <button type="button" className="show-close" onClick={(e) => { e.stopPropagation(); onDone(); }}>Close</button>
    </div>,
    document.body,
  );
}

/** One award: the names roll, and one stays. */
function Award({ a, names }) {
  const step = useSteps([1100, 2400]);
  const [k, setK] = useState(0);
  useEffect(() => {
    if (step !== 0) return undefined;
    const id = setInterval(() => setK((x) => x + 1), 85);
    return () => clearInterval(id);
  }, [step]);
  const won = step >= 1;
  return (
    <div className={`show-award${a.mine ? ' mine' : ''}`}>
      <span className="show-medal">
        {won && <Confetti n={a.mine ? 90 : 46} far={a.mine ? 1.3 : 0.9} gold={!a.mine} />}
        <b><TileIcon slug={a.art} fallback={<span>{a.icon}</span>} /></b>
      </span>
      <h2>{a.title}</h2>
      <p>{a.what}</p>
      <div className="show-name">
        {!won && step < 0 && <span className="wait">goes to…</span>}
        {!won && step === 0 && <span key={k} className="roll" aria-hidden="true">{names[k % names.length]}</span>}
        {won && <strong style={{ '--long': Math.max(1, a.who.length / 13) }}>{a.mine && !a.shared ? 'You!' : a.who}</strong>}
      </div>
      <p className="show-detail">{won ? a.detail : '\u00a0'}</p>
    </div>
  );
}
