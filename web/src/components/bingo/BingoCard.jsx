import { Fragment, useEffect, useRef, useState } from 'react';
import { colLetter } from '../../lib/board.js';
import { cardCells, tileState } from '../../lib/bingo.js';
import { markText } from '../../lib/groupFun.js';
import TileIcon from '../TileIcon.jsx';
import { CROWN_BOX, CrownArt } from '../regions/RegionCrown.jsx';
import { Confetti } from '../fun/kit.jsx';
import '../fun/tile.css';

/**
 * The bingo card: every tile visible from the start, any of them workable at
 * any time. Same grid vocabulary as the battleships boards (axis rails, the
 * `.cell` material) so the two modes read as one app.
 *
 * `doneIds` switches the card to someone else's: a Set of the tile ids that
 * team has completed, taken from the standings. Their in-progress tiles are
 * not shown -- evidence is team-private, and only "completed" is public.
 *
 * `marks` is who on the team is on which tile (useTileMarks), for one's own
 * card only.
 *
 * A card with every tile done wears a crown, which falls onto it the moment
 * the last one is finished in front of us. `whose` is the team, so that looking
 * at another card is not such a moment.
 *
 * A square names its task. On a big card the names would be unreadable
 * slivers, so from 8x8 up only the artwork shows and the name is in the
 * tooltip and the panel. A tile with no artwork shows its name at any size --
 * a stand-in picture would make every undrawn tile look like the same task.
 */
export default function BingoCard({ size, tiles, doneIds = null, selectedId, onSelect, marks = null, whose = null }) {
  const byPosition = new Map(tiles.map((t) => [t.position, t]));
  const full = tiles.length > 0 && tiles.every((t) => (doneIds ? doneIds.has(t.id) : t.claim_status === 'completed'));
  const was = useRef({ whose, full });
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (was.current.whose !== whose || !full) setFresh(false);
    else if (!was.current.full) setFresh(true);
    was.current = { whose, full };
  }, [whose, full]);
  const compact = size >= 8;
  // Six and seven across: room for a caption on a wide screen, not on a phone.
  const mid = size === 6 || size === 7;
  // From the middle of the card, 0, to its corners, 1: the order it turns over in when the event starts.
  const far = (r, c) => (size > 1 ? Math.hypot(r * 2 - size + 1, c * 2 - size + 1) / ((size - 1) * Math.SQRT2) : 0);

  return (
    <div className={`board bingo-board${full ? ' crowned' : ''}`}>
      {full && (
        <span className={`bingo-crown${fresh ? ' fresh' : ''}`} role="img" aria-label="Every tile done">
          <svg viewBox={CROWN_BOX}><CrownArt /></svg>
          {fresh && <Confetti gold />}
        </span>
      )}
      <div
        className={`board-grid bingo-grid${compact ? ' compact' : ''}${mid ? ' mid' : ''}`}
        style={{ gridTemplateColumns: `1.4rem repeat(${size}, minmax(0, 1fr))` }}
      >
        <div className="corner" />
        {Array.from({ length: size }, (_, i) => (
          <div key={`h${i}`} className="axis">{colLetter(i + 1)}</div>
        ))}

        {Array.from({ length: size }, (_, r) => (
          <Fragment key={`row${r}`}>
            <div className="axis">{r + 1}</div>
            {cardCells(size).slice(r * size, (r + 1) * size).map(({ position, label }, c) => {
              const tile = byPosition.get(position);
              if (!tile) return <div key={position} className="cell empty" />;

              const state = doneIds
                ? (doneIds.has(tile.id) ? 'done' : 'open')
                : tileState(tile);

              const cls = [
                'cell', 'bingo-cell', 'clickable',
                state === 'done' ? 'done' : '',
                state === 'progress' ? 'progress' : '',
                selectedId === tile.id ? 'picked' : '',
              ].filter(Boolean).join(' ');

              return (
                <button
                  key={position}
                  data-tile={tile.id}
                  className={cls}
                  style={{ '--d': far(r, c).toFixed(2) }}
                  title={`${label} — ${tile.name ?? 'tile'}${
                    state === 'done' ? ' · completed' : state === 'progress' ? ' · in progress' : ''}`}
                  aria-pressed={selectedId === tile.id}
                  onClick={() => onSelect?.(tile)}
                >
                  {tile.icon
                    ? <TileIcon slug={tile.icon} fallback={<span className="bingo-name">{tile.name}</span>} />
                    : <span className="bingo-name">{compact ? label : tile.name}</span>}
                  {tile.icon && !compact && <span className="bingo-caption">{tile.name}</span>}
                  {state !== 'done' && marks?.has(tile.id) && (
                    <span className="on-this-badge" aria-label={markText(marks.get(tile.id))}>
                      🙋{marks.get(tile.id).count > 1 ? marks.get(tile.id).count : ''}
                    </span>
                  )}
                  {state === 'done' && <span className="mark" aria-hidden="true">✓</span>}
                </button>
              );
            })}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
