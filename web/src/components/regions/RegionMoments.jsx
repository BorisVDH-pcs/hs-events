import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { boardMark, momentsBetween } from '../../lib/regionMoments.js';
import { pts, tileInitial } from '../../lib/regions.js';
import TileIcon from '../TileIcon.jsx';
import { CROWN_BOX, CrownArt } from './RegionCrown.jsx';
import { Burst, useLeaving } from '../fun/moment.jsx';
import { CheerButtons } from '../fun/Cheers.jsx';
import { playTune } from '../../lib/tunes.js';
import './moments.css';

const SLIP_MS = 5000;
const CARD_MS = 3600;
const CROWN_MS = 7000;

/**
 * What just happened to my team, one thing at a time: [moment, next].
 *
 * Worked out by comparing each board with the one before it, so it does not
 * matter who did it or how it reached this page. The first board of a game
 * only sets the mark: nobody is congratulated on yesterday.
 *
 *   scope    the game and team; a change starts over
 *   live     false for a game that is not running: nothing is celebrated
 *   dress    (moment) => the moment as it is shown, or null to leave it out
 */
export function useMoments({ view, scope, live, dress }) {
  const mark = useRef(null);
  const how = useRef(dress);
  how.current = dress;
  const [queue, setQueue] = useState([]);

  useEffect(() => {
    const was = mark.current;
    mark.current = { scope, live, board: boardMark(view) };
    if (!was || was.scope !== scope || !live || !was.live) {
      setQueue((q) => (q.length ? [] : q));
      return;
    }
    const fresh = momentsBetween(was.board, view).map((m) => how.current(m)).filter(Boolean);
    if (!fresh.length) return;
    const at = Date.now();
    setQueue((q) => [...q, ...fresh.map((m, i) => ({ ...m, id: `${at}-${i}` }))]);
  }, [view, scope, live]);

  const next = useCallback(() => setQueue((q) => q.slice(1)), []);
  return [queue[0] ?? null, next];
}

/**
 * One moment, over the page:
 *
 *   big    the player's own task, or a region earned: a card in the middle.
 *          A tap puts it away; one with nothing to choose leaves by itself.
 *   slip   anything a teammate did: a slip at the top that covers nothing the
 *          player is busy with, and leaves by itself.
 *
 *   onLook  goes to what it is about: the map to pick on, the new region, or a teammate's task
 *   cheers  see CheerButtons: on a teammate's
 */
export default function RegionMoment({ moment, onDone, onLook, cheers = null }) {
  const { kind, region, big, line } = moment;
  const stays = big && line;
  const close = useLeaving(onDone, stays ? null : big ? CARD_MS : kind === 'crown' ? CROWN_MS : SLIP_MS, big);
  const lookRef = useRef(null);

  useEffect(() => { if (kind !== 'open') playTune('done'); }, [kind]);
  useEffect(() => { if (stays) lookRef.current?.focus({ preventScroll: true }); }, [stays]);

  const look = () => { close(); onLook(moment); };

  if (kind === 'open') {
    return createPortal(
      <div className="moment slip" role="status">
        <div className="moment-card">
          <p className="moment-kicker">Your team opened</p>
          <h3>{region.name}</h3>
          <button type="button" onClick={look}>Look</button>
        </div>
      </div>,
      document.body,
    );
  }

  if (kind === 'crown') {
    return createPortal(
      <div className={`moment slip crown${moment.onMap ? ' low' : ''}`} role="status">
        <div className="moment-card">
          <div className="moment-medal" aria-hidden="true">
            <svg viewBox={CROWN_BOX}><CrownArt /></svg>
          </div>
          <p className="moment-kicker">Every task done</p>
          <h3>{region.name} complete</h3>
          <p className="moment-note">{region.points} of {pts(region.total)}</p>
          {!moment.onMap && <button type="button" onClick={look}>Look</button>}
        </div>
      </div>,
      document.body,
    );
  }

  const { tile, from, to } = moment;
  const share = (n) => `${Math.min(100, (100 * n) / Math.max(1, region.total ?? 1))}%`;
  const left = Math.max(0, (region.need ?? 0) - to);
  return createPortal(
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div className={`moment ${big ? 'big' : 'slip'}${line ? ' line' : ''}`} onClick={big ? close : undefined}>
      <div
        className="moment-card" role={stays ? 'dialog' : 'status'} aria-label={stays ? 'New region earned' : undefined}
        onClick={stays ? (e) => e.stopPropagation() : undefined}
      >
        {stays && <span className="moment-rays" aria-hidden="true" />}
        <div className="moment-medal" aria-hidden="true">
          {big && <Burst />}
          <span className="moment-art"><TileIcon slug={tile.icon} fallback={<b>{tileInitial(tile.name)}</b>} /></span>
          <span className="moment-worth">+{tile.worth}</span>
        </div>
        <p className="moment-kicker">{big && !moment.byTeam ? 'Task complete' : 'Your team finished'}</p>
        <h3>{tile.name}</h3>
        <div className="moment-bar" style={{ '--from': share(from), '--to': share(to), '--at': share(region.need ?? 0) }} aria-hidden="true">
          <i className="fill" /><i className="mark" />
        </div>
        <p className="moment-note">
          {region.name} {to}/{pts(region.total ?? 0)}
          {!line && left > 0 && ` · ${left} to go`}
        </p>
        {line && (
          <div className="moment-earned">
            <strong>New region earned!</strong>
            <button ref={lookRef} type="button" onClick={look}>Choose it on the map</button>
            {stays && <button type="button" className="ghost" onClick={close}>Later</button>}
          </div>
        )}
        {!big && <CheerButtons cheers={cheers} tileId={tile.id} />}
        {!big && !line && <button type="button" className="moment-look" onClick={look}>Look</button>}
      </div>
    </div>,
    document.body,
  );
}
