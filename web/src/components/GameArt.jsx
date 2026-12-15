import { metricIcon, metricInitials, metricLabel } from '../lib/challenge.js';
import TileIcon from './TileIcon.jsx';

/**
 * A picture on every card, because a page about events with none on it reads
 * as a page of settings.
 *
 * A challenge has a real one: the boss, skill, raid or tier of clue it is
 * scored on, the same artwork its board and its sign-up screen already show.
 * The four board modes have no single subject to draw -- a bingo is ninety
 * tiles -- so they get a drawn mark of the game itself, rather than one tile's
 * picture pretending to stand for the whole event.
 *
 * Moved out of Home.jsx when Game history started drawing the same marks on
 * its own cards: one set of marks, two lists.
 */
export default function GameArt({ game }) {
  if (game.mode === 'challenge') {
    const label = metricLabel(game.metrics ?? game.metric);
    return (
      <TileIcon
        slug={metricIcon(game.metric)}
        fallback={(
          <span className="home-art-word" aria-hidden="true">
            {label ? metricInitials(label) : '?'}
          </span>
        )}
      />
    );
  }
  return (
    <svg className="home-art-mark" viewBox="0 0 24 24" aria-hidden="true">
      {MODE_MARKS[game.mode] ?? MODE_MARKS.default}
    </svg>
  );
}

/* Drawn rather than borrowed: one stroke weight, no fill, so the four of them
   read as one set at card size and at lead size. */
const MODE_MARKS = {
  battleships: (
    <>
      <circle cx="12" cy="12" r="7.4" />
      <circle cx="12" cy="12" r="2.3" />
      <path d="M12 2.2v3.6M12 18.2v3.6M2.2 12h3.6M18.2 12h3.6" />
    </>
  ),
  bingo: (
    <>
      <rect x="3.2" y="3.2" width="17.6" height="17.6" rx="2.6" />
      <path d="M3.2 9.07h17.6M3.2 14.93h17.6M9.07 3.2v17.6M14.93 3.2v17.6" />
    </>
  ),
  snakes: (
    <>
      <path d="M7.2 2.8v18.4M16.8 2.8v18.4" />
      <path d="M7.2 7.4h9.6M7.2 12h9.6M7.2 16.6h9.6" />
    </>
  ),
  territory: (
    <>
      <path d="M12 2.6 20.4 7.3v9.4L12 21.4 3.6 16.7V7.3Z" />
      <path d="M12 11.5 20.4 7.3M12 11.5 3.6 7.3M12 11.5v9.9" />
    </>
  ),
  // A trophy: a league, and one to win. A folded map until 2026-12-15, when
  // Boris chose this for HS Leagues from six drawn options -- for every
  // Region Bingo, since the mark belongs to the mode, not the event.
  regions: (
    <>
      <path d="M7.5 3.5h9V8a4.5 4.5 0 0 1-9 0Z" />
      <path d="M7.5 5.3H5.2a2.5 2.5 0 0 0 2.7 3.8M16.5 5.3h2.3a2.5 2.5 0 0 1-2.7 3.8" />
      <path d="M12 12.5V16M10 16h4l.6 4.5H9.4Z" />
    </>
  ),
  default: (
    <>
      <path d="M6 21.4V3" />
      <path d="M6 4h12.6l-2.7 4 2.7 4H6" />
    </>
  ),
};
