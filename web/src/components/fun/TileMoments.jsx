import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { doneTiles, tileMoment } from '../../lib/tileMoments.js';
import TileIcon from '../TileIcon.jsx';
import { Burst, useLeaving } from './moment.jsx';
import { CheerButtons } from './Cheers.jsx';
import { playTune } from '../../lib/tunes.js';
import './tile.css';

const BIG_MS = 3600;
const SLIP_MS = 5000;

/**
 * A tile my team just finished: [moment, done], one at a time.
 *
 * Worked out by comparing each board with the one before it, like the region
 * moments, so it does not matter who finished it. The first board of a game
 * only sets the mark: nobody is congratulated on yesterday.
 *
 *   scope    the game and team; a change starts over
 *   live     false for a game that is not running: its end is told by the replay
 *   mine     the tile this player has open
 *   dress    (moment) => how it is shown, see TileMoment
 */
export function useTileMoment({ tiles, scope, live, mine = null, dress }) {
  const mark = useRef(null);
  const how = useRef(null);
  how.current = { mine, dress };
  const [moment, setMoment] = useState(null);
  useEffect(() => {
    const was = mark.current;
    mark.current = { scope, live, done: doneTiles(tiles) };
    if (!was || was.scope !== scope || !live || !was.live) { setMoment(null); return; }
    const fresh = tileMoment(was.done, tiles, how.current.mine);
    if (fresh) setMoment({ id: `${fresh.tile.id}-${Date.now()}`, ...fresh, ...how.current.dress(fresh) });
  }, [tiles, scope, live]);
  return [moment, useCallback(() => setMoment(null), [])];
}

/**
 * One tile finished, over the page.
 *
 *   big      the player's own: a card in the middle that a tap puts away.
 *            Otherwise a teammate's: a slip at the top that covers nothing.
 *   tile     { name, icon }
 *   worth    the badge on its picture
 *   bar      { from, to, of }: how far the team is, before and after
 *   fuse     ms a fuse burns down in instead, for a shot about to go off
 *   note     the quiet line under it
 *   lead     what the team can do now, in large letters
 *   action   { label, run }: the button under that. A big card with one waits for an answer.
 *   onLook   a slip's button to what it is about
 *   cheers   see CheerButtons: on a teammate's
 *   ms       how long it stays
 */
export default function TileMoment({ moment, cheers = null, onDone }) {
  const { big, tile, more = 0, worth, bar, fuse, note, lead, action, onLook, ms } = moment;
  const stays = Boolean(big && action);
  const close = useLeaving(onDone, stays ? null : ms ?? (big ? BIG_MS : SLIP_MS), big);
  useEffect(() => { playTune('done'); }, []);
  const first = useRef(null);
  useEffect(() => { if (stays) first.current?.focus({ preventScroll: true }); }, [stays]);
  const go = (run) => () => { close(); run(); };
  const share = (n) => `${Math.min(100, (100 * n) / Math.max(1, bar.of))}%`;

  return createPortal(
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div className={`moment tile ${big ? 'big' : 'slip'}${stays ? ' line' : ''}`} onClick={big ? close : undefined}>
      <div
        className="moment-card" role={stays ? 'dialog' : 'status'} aria-label={stays ? 'Tile complete' : undefined}
        onClick={stays ? (e) => e.stopPropagation() : undefined}
      >
        {stays && <span className="moment-rays" aria-hidden="true" />}
        <div className="moment-medal" aria-hidden="true">
          {big && <Burst />}
          <span className="moment-art"><TileIcon slug={tile.icon} fallback={<b>{tile.name?.[0]}</b>} /></span>
          {worth && <span className="moment-worth">{worth}</span>}
        </div>
        <p className="moment-kicker">
          {more > 0 ? `${more + 1} tiles complete` : big ? 'Tile complete' : 'Your team finished'}
        </p>
        <h3>{tile.name}</h3>
        {bar && (
          <div className="moment-bar" style={{ '--from': share(bar.from), '--to': share(bar.to) }} aria-hidden="true"><i className="fill" /></div>
        )}
        {fuse && <div className="moment-fuse" style={{ '--ms': `${fuse}ms` }} aria-hidden="true"><i /></div>}
        {note && <p className="moment-note">{note}</p>}
        {lead && (
          <div className="moment-earned">
            <strong>{lead}</strong>
            {stays && <button ref={first} type="button" onClick={go(action.run)}>{action.label}</button>}
            {stays && <button type="button" className="ghost" onClick={close}>Later</button>}
          </div>
        )}
        {!big && <CheerButtons cheers={cheers} tileId={tile.id} />}
        {!big && onLook && <button type="button" className="moment-look" onClick={go(onLook)}>Look</button>}
      </div>
    </div>,
    document.body,
  );
}
