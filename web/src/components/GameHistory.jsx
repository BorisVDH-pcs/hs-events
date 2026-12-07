import { useState } from 'react';
import { modeLabel } from '../lib/site.js';
import { metricLabel } from '../lib/challenge.js';
import {
  PODIUM, barShare, competitorWord, filterHistory, ordinal, placeStandings,
  resultKind, scoreText, scoredOn, sortHistory,
} from '../lib/history.js';
import GameArt from './GameArt.jsx';

/**
 * Game history on Home: every finished event, everybody's, newest first.
 *
 * ONE SHAPE FOR SIX MODES. A finished event is shown as its result -- a
 * ranked list with a number each -- because that is the one thing every mode
 * has, however many boards it was played on (lib/history.js says why). Two
 * sides read as a scoreline, three or more as a podium of three with the rest
 * folded behind "Full results".
 *
 * BOARDS ONLY WHERE A BOARD SAYS SOMETHING A NUMBER CANNOT. A bingo played by
 * five teams was five cards, and which squares each team filled is the story
 * of how it was won -- so the full results draw every team's card side by
 * side, small, in finishing order. The other modes say all of it with the bar.
 *
 * Cards are articles, not buttons: each has two things to press (the results
 * and the board), and a button inside a button is two targets where a player
 * can see one.
 */
const PAGE = 6;

export default function GameHistory({ games, onPick }) {
  const [which, setWhich] = useState('all');
  const [openId, setOpenId] = useState(null);
  const [shown, setShown] = useState(PAGE);

  const all = sortHistory(games);
  if (all.length === 0) return null;

  const mineCount = filterHistory(all, 'mine').length;
  // "Yours" with nothing in it is not a choice, so the filter only appears
  // once this player has a finished event to their name.
  const showFilter = mineCount > 0 && mineCount < all.length;
  const list = filterHistory(all, showFilter ? which : 'all');
  const page = list.slice(0, shown);

  return (
    <section className="history" aria-labelledby="history-title">
      <div className="home-section-head">
        <h3 id="history-title">Game history</h3>
        {showFilter && (
          <div className="tabs home-tabs" role="tablist" aria-label="Game history">
            <button
              role="tab"
              aria-selected={which === 'all'}
              className={which === 'all' ? 'on' : ''}
              onClick={() => { setWhich('all'); setShown(PAGE); }}
            >
              All
              <span className="home-tab-count">{all.length}</span>
            </button>
            <button
              role="tab"
              aria-selected={which === 'mine'}
              className={which === 'mine' ? 'on' : ''}
              onClick={() => { setWhich('mine'); setShown(PAGE); }}
            >
              Yours
              <span className="home-tab-count">{mineCount}</span>
            </button>
          </div>
        )}
      </div>

      <ul className="history-list">
        {page.map((g) => (
          <li key={g.gameId} className={openId === g.gameId ? 'open' : ''}>
            <HistoryCard
              game={g}
              open={openId === g.gameId}
              onToggle={() => setOpenId((id) => (id === g.gameId ? null : g.gameId))}
              onPick={onPick}
            />
          </li>
        ))}
      </ul>

      {list.length > shown && (
        <button className="link history-more" onClick={() => setShown((n) => n + PAGE)}>
          Show older events ({list.length - shown})
        </button>
      )}
    </section>
  );
}

const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const DAY_YEAR = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** "12 – 26 Oct", "ended 26 Oct", or the year added once it is not this one. */
function whenText(game) {
  const parse = (iso) => {
    const d = iso ? new Date(iso) : null;
    return d && !Number.isNaN(d.getTime()) ? d : null;
  };
  const start = parse(game.startsAt);
  const end = parse(game.endedAt);
  const fmt = (d) => (d.getFullYear() === new Date().getFullYear() ? DAY : DAY_YEAR).format(d);
  if (start && end) return `${fmt(start)} – ${fmt(end)}`;
  if (end) return `ended ${fmt(end)}`;
  if (start) return `started ${fmt(start)}`;
  const made = parse(game.createdAt);
  return made ? `made ${fmt(made)}` : null;
}

function HistoryCard({ game, open, onToggle, onPick }) {
  const rows = placeStandings(game);
  const kind = resultKind(game);
  const me = rows.find((r) => r.mine) ?? null;
  const n = rows.length;
  const score = game.mode === 'challenge' ? metricLabel(game.metrics ?? game.metric) : null;

  const meta = [
    score ?? modeLabel(game.mode),
    n > 0 ? competitorWord(game, n) : null,
    whenText(game),
  ].filter(Boolean).join(' · ');

  return (
    <article className={`history-card${open ? ' open' : ''}${game.myId != null ? ' played' : ''}`}>
      <header className="history-head">
        <span className="home-art"><GameArt game={game} /></span>
        <span className="history-title">
          <span className="history-name">{game.gameName}</span>
          <span className="history-meta">{meta}</span>
        </span>
        {game.myId != null && <YouChip row={me} />}
      </header>

      {/* The scoreline stays when opened -- it is the headline, and the table
          under it only adds the detail. The podium does not: it would be the
          first three rows of the table, twice. */}
      {kind === 'duel' && <Duel game={game} rows={rows} />}
      {kind === 'podium' && !open && <Podium game={game} rows={rows} />}
      {open && kind !== 'empty' && <FullResults game={game} rows={rows} />}
      {kind === 'empty' && (
        <p className="history-none muted">
          {/* No standings at all is the fallback row (no game_history() on
              this database): the result exists, it just is not here. */}
          {game.unreadable
            ? 'The result could not be read.'
            : n === 0 && game.myId != null ? 'The result is on the board.' : 'Ended before anybody scored.'}
        </p>
      )}

      <footer className="history-foot">
        {kind !== 'empty' && (
          <button
            type="button"
            className="link history-toggle"
            aria-expanded={open}
            onClick={onToggle}
          >
            {open ? 'Hide full results' : 'Full results'}
          </button>
        )}
        {/* Only for those who were in it. Anybody else opening a past game
            lands on the waiting room, which is the wrong thing to offer. */}
        {game.myId != null && (
          <button type="button" className="link" onClick={() => onPick(game.gameId)}>
            Open the board →
          </button>
        )}
      </footer>
    </article>
  );
}

/** The one fact about this event that is about the player. */
function YouChip({ row }) {
  let text = 'You played';
  let tone = '';
  if (row?.winner) { text = 'You won'; tone = ' won'; }
  else if (row?.place) { text = `You came ${ordinal(row.place)}`; }
  return <span className={`history-you${tone}`}>{text}</span>;
}

function Crown() {
  return (
    <svg className="history-crown" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 18h18l-1.6-10-4.9 4.2L12 5l-2.5 7.2L4.6 8Z" />
    </svg>
  );
}

/**
 * Two sides: a scoreline, winner on the left. Battleships is always this,
 * and so is any bingo or territory that only had two teams.
 */
function Duel({ game, rows }) {
  const [a, b] = rows;
  const unit = scoredOn(game);
  return (
    <div className="history-duel" aria-label={`${a.name} ${scoreText(game, a.score)}, ${b.name} ${scoreText(game, b.score)}`}>
      <span className={`duel-side left${a.winner ? ' winner' : ''}${a.mine ? ' mine' : ''}`}>
        {a.winner && <Crown />}
        <span className="duel-name">{a.name}</span>
      </span>
      <span className="duel-score" aria-hidden="true">
        <span className={a.winner ? 'lead' : ''}>{scoreText(game, a.score, { short: true })}</span>
        <span className="duel-dash">–</span>
        <span className={b.winner ? 'lead' : ''}>{scoreText(game, b.score, { short: true })}</span>
      </span>
      <span className={`duel-side right${b.winner ? ' winner' : ''}${b.mine ? ' mine' : ''}`}>
        <span className="duel-name">{b.name}</span>
        {b.winner && <Crown />}
      </span>
      {unit && <span className="duel-unit">{unit}</span>}
    </div>
  );
}

/**
 * Three or more: the top three on a short list, medal colours on the place.
 * Not the challenge ranking's tall podium -- six of those in a grid would be
 * a page of podiums -- but the same three colours, so first looks like first
 * wherever it is shown.
 */
function Podium({ game, rows }) {
  const top = rows.slice(0, PODIUM);
  const more = rows.length - top.length;
  // If the player finished below the podium, say where on the card rather
  // than making them open it: it is the one row they came here to find.
  const me = rows.find((r) => r.mine && !top.includes(r)) ?? null;
  return (
    <div className="history-podium-wrap">
      <ol className="history-podium">
        {top.map((r) => <PodiumRow key={r.id} game={game} row={r} />)}
      </ol>
      {more > 0 && (
        <p className="history-rest">
          {me
            ? `and ${more} more · you were ${me.place ? ordinal(me.place) : 'unplaced'} on ${scoreText(game, me.score)}`
            : `and ${more} more`}
        </p>
      )}
    </div>
  );
}

function PodiumRow({ game, row }) {
  const medal = row.place && row.place <= 3 ? ` medal-${row.place}` : '';
  return (
    <li className={`history-row${medal}${row.winner ? ' winner' : ''}${row.mine ? ' mine' : ''}`}>
      <span className="history-place" aria-label={row.place ? `${ordinal(row.place)} place` : 'No place'}>
        {row.place ?? '–'}
      </span>
      <span className="history-who">
        {row.name}
        {row.mine && <span className="muted"> (you)</span>}
      </span>
      <span className="history-figure">{scoreText(game, row.score)}</span>
    </li>
  );
}

/**
 * Everybody, with a bar each, and -- for a bingo -- every team's card.
 */
function FullResults({ game, rows }) {
  const cards = game.mode === 'bingo' && game.boardSize > 0
    && rows.some((r) => Array.isArray(r.done));
  return (
    <div className="history-full">
      <ol className="history-table">
        {rows.map((r, i) => {
          const medal = r.place && r.place <= 3 ? ` medal-${r.place}` : '';
          // Same score as the row above, lower place: the server broke the tie
          // on time. Said, because "128, 128" in second and third otherwise
          // reads as a mistake.
          const above = rows[i - 1];
          const later = above && r.place !== null && above.place !== null
            && r.score === above.score && r.place > above.place;
          return (
            <li key={r.id} className={`history-row${medal}${r.winner ? ' winner' : ''}${r.mine ? ' mine' : ''}`}>
              <span className="history-place">{r.place ?? '–'}</span>
              <span className="history-who">
                {r.name}
                {r.mine && <span className="muted"> (you)</span>}
                {r.players > 0 && game.solo !== true && (
                  <span className="history-players">{r.players} {r.players === 1 ? 'player' : 'players'}</span>
                )}
                {later && <span className="history-players">level, but later</span>}
              </span>
              <span className="history-figure">{scoreText(game, r.score)}</span>
              <span className="history-bar" aria-hidden="true">
                <span style={{ width: `${barShare(game, r, rows) * 100}%` }} />
              </span>
            </li>
          );
        })}
      </ol>

      {cards && (
        <>
          <h4 className="history-sub">Final cards</h4>
          <ul className="history-cards">
            {rows.map((r) => <MiniCard key={r.id} size={game.boardSize} row={r} />)}
          </ul>
        </>
      )}
    </div>
  );
}

/**
 * One team's bingo card at thumbnail size: a square per tile, filled where
 * they finished it. Small multiples -- the same grid, side by side, in
 * finishing order -- so the difference between first and fourth is something
 * you see before you count it.
 */
function MiniCard({ size, row }) {
  const done = new Set(row.done ?? []);
  const cells = Array.from({ length: size * size }, (_, i) => i);
  return (
    <li className={`mini-card${row.winner ? ' winner' : ''}${row.mine ? ' mine' : ''}`}>
      <span
        className="mini-grid"
        style={{ gridTemplateColumns: `repeat(${size}, 1fr)` }}
        role="img"
        aria-label={`${row.name}: ${done.size} of ${size * size} tiles`}
      >
        {cells.map((i) => <span key={i} className={done.has(i) ? 'on' : ''} />)}
      </span>
      <span className="mini-name">
        {row.winner && <Crown />}
        {row.name}
      </span>
    </li>
  );
}
