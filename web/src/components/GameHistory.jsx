import { useState } from 'react';
import { modeLabel } from '../lib/site.js';
import { metricLabel } from '../lib/challenge.js';
import {
  PODIUM, barShare, battleBoards, bingoCards, boardSquare, competitorWord, filterHistory, gameLink,
  ordinal, placeStandings, regionMaps, restText, resultKind, scoreText, scoredOn, snakesBoard, sortHistory,
  territoryFinal,
} from '../lib/history.js';
import { tileInitial } from '../lib/regions.js';
import { scoreLabel } from '../lib/territory.js';
import { markerColor } from '../lib/snakes.js';
import SnakesBoard from './snakes/SnakesBoard.jsx';
import TerritoryMap from './territory/TerritoryMap.jsx';
import RegionMap from './regions/RegionMap.jsx';
import GameArt from './GameArt.jsx';
import TileIcon from './TileIcon.jsx';
import { coordLabel } from '../lib/board.js';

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
 * side, small, in finishing order. A battleships is two fleets that were
 * secret until the end, and seeing them is the end of the game -- so opening
 * one shows both boards (20261207170000). The other modes say all of it with
 * the bar.
 *
 * Cards are articles, not buttons: each has two things to press (the results
 * and the board), and a button inside a button is two targets where a player
 * can see one.
 */
const PAGE = 6;

export default function GameHistory({ games, onPick, onSpectate }) {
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
              onSpectate={onSpectate}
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

function HistoryCard({ game, open, onToggle, onPick, onSpectate }) {
  const rows = placeStandings(game);
  const kind = resultKind(game);
  const me = rows.find((r) => r.mine) ?? null;
  const n = rows.length;
  const score = game.mode === 'challenge' ? metricLabel(game.metrics ?? game.metric) : null;
  // A battleships with its fleets: opening it shows the two boards instead of
  // a two-row table that would only repeat the scoreline.
  const boards = battleBoards(game, rows);
  const link = gameLink(game, rows);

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

      {/* The scoreline stays when opened -- it is the headline, and what is
          under it only adds the detail. The podium does not: it would be the
          first three rows of the table, twice. */}
      {kind === 'duel' && <Duel game={game} rows={rows} />}
      {kind === 'podium' && !open && <Podium game={game} rows={rows} />}
      {open && boards && <BattleBoards boards={boards} />}
      {open && !boards && kind !== 'empty' && <FullResults game={game} rows={rows} />}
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
            {boards
              ? (open ? 'Hide the boards' : 'Show the boards')
              : (open ? 'Hide full results' : 'Full results')}
          </button>
        )}
        {/* The real game, for everybody: read only, starting on your own
            team if you played (lib/history.js gameLink). A spectator on a
            board game goes in through onSpectate; a challenge's page and a
            player's own board are just opened. */}
        {link && (
          <button
            type="button"
            className="link"
            onClick={() => (link.kind === 'spectate' && onSpectate
              ? onSpectate({ gameId: game.gameId, teamId: link.teamId, teamName: link.teamName, myTeamId: link.myTeamId })
              : onPick(game.gameId))}
          >
            {link.label} →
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
 * Three or more: the top three on a podium -- first in the middle and
 * tallest, second and third either side -- with everybody else folded into
 * one line under it.
 *
 * The challenge ranking's podium (ChallengeLadder) at the size of a card: the
 * same medal colours, the same crown, and the same rule that nobody stands on
 * a step for nothing, so first looks like first wherever it is shown. Only a
 * competitor who scored gets a step; a step nobody earned is drawn as an empty
 * outline, so first stays in the middle.
 *
 * In place order in the markup, for a screen reader; only CSS `order` puts
 * first in the middle.
 */
function Podium({ game, rows }) {
  const top = rows.filter((r) => r.place !== null).slice(0, PODIUM);
  const rest = restText(game, rows, top);
  return (
    <div className="history-podium-wrap">
      <ol className="history-podium">
        {[0, 1, 2].map((slot) => (
          <PodiumStep key={slot} slot={slot} game={game} row={top[slot]} />
        ))}
      </ol>
      {rest && <p className="history-rest">{rest}</p>}
    </div>
  );
}

function PodiumStep({ slot, game, row }) {
  if (!row) {
    return (
      <li className={`step slot-${slot} empty`} aria-hidden="true">
        <span className="step-base" />
      </li>
    );
  }
  // The colour follows the place, not the step: a tie for second is two silvers.
  const medal = Math.min(row.place, 3);
  return (
    <li className={`step slot-${slot} medal-${medal}${row.winner ? ' winner' : ''}${row.mine ? ' mine' : ''}`}>
      {row.winner && <Crown />}
      {/* Yours in gold, with a ring on the step, rather than a "You" tag: a
          third of a card has no room for one beside a name, and the badge in
          the card's header already says where you came. */}
      <span className="step-name">
        <span className="name">{row.name}</span>
      </span>
      <span className="step-figure">{scoreText(game, row.score)}</span>
      <span className="step-base" aria-label={`${ordinal(row.place)} place`}>{row.place}</span>
    </li>
  );
}

/**
 * Everybody, with a bar each, and the board: for a bingo every team's card,
 * for a snakes and ladders the board with every team where it ended -- both
 * with their real tiles on (20261207210000) -- and for a territory or a
 * Region Bingo the world map as it stood at the end (20261207220000).
 */
function FullResults({ game, rows }) {
  const real = bingoCards(game, rows);
  // An older server sent no tiles: the plain squares, as before.
  const cards = !real && game.mode === 'bingo' && game.boardSize > 0
    && rows.some((r) => Array.isArray(r.done));
  const snakes = snakesBoard(game, rows);
  const land = territoryFinal(game, rows);
  const realm = regionMaps(game, rows);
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
                {Number.isInteger(r.places) && <span className="history-players">{scoreLabel(r)}</span>}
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

      {real && (
        <>
          <h4 className="history-sub">Final cards</h4>
          <ul className="history-bingo">
            {real.map((c) => <BingoMini key={c.row.id} card={c} />)}
          </ul>
        </>
      )}
      {cards && (
        <>
          <h4 className="history-sub">Final cards</h4>
          <ul className="history-cards">
            {rows.map((r) => <MiniCard key={r.id} size={game.boardSize} row={r} />)}
          </ul>
        </>
      )}
      {snakes && (
        <>
          <h4 className="history-sub">Final board</h4>
          {/* The game's own board, read only: nothing to press, nobody's
              squares coloured, every team on the square it ended on. */}
          <div className="history-snakes">
            <SnakesBoard
              tiles={snakes.tiles}
              teams={snakes.teams}
              myTeamId={snakes.myTeamId}
              jumps={snakes.jumps}
              shown={snakes.shown}
              selected={null}
              revealed
            />
          </div>
        </>
      )}
      {land && (
        <>
          <h4 className="history-sub">Final map</h4>
          {/* The game's own map, read only: every place in the colour of the
              team that held it when the game ended. Drag and + / − to look
              closer; nothing to open. */}
          <div className="history-map">
            <TerritoryMap
              teams={land.teams}
              myTeamId={land.myTeamId}
              owners={land.owners}
              homes={land.homes}
              open={NO_PLACES}
              attacked={NO_PLACES}
              status="finished"
              selected={null}
              onSelect={ignore}
              bonuses={land.bonuses}
              wheelZoom={false}
            />
          </div>
        </>
      )}
      {realm && <RegionsFinal maps={realm} />}
    </div>
  );
}

const NO_PLACES = new Set();
const ignore = () => {};

/**
 * A finished Region Bingo's map, one team at a time: the pills over it pick
 * whose. Each team's map is its own screen at the end of the game -- the
 * regions it opened lit, gold where it went over the line, its points out of
 * every region's total -- and the dots under a name are every team that
 * opened that region.
 */
function RegionsFinal({ maps }) {
  const [teamId, setTeamId] = useState(maps.start);
  const shown = maps.teams.find((t) => t.id === teamId) ?? maps.teams[0];
  if (!shown) return null;
  return (
    <>
      <h4 className="history-sub">Final map</h4>
      {maps.teams.length > 1 && (
        <div className="tabs history-map-tabs" role="group" aria-label="Whose map">
          {maps.teams.map((t) => (
            <button
              key={t.id} type="button"
              className={t.id === shown.id ? 'on' : undefined}
              aria-pressed={t.id === shown.id}
              onClick={() => setTeamId(t.id)}
            >
              <span className="history-map-dot" style={{ background: markerColor(t.slot) }} aria-hidden="true" />
              {t.name}
            </button>
          ))}
        </div>
      )}
      <div className="history-map history-regions">
        <RegionMap view={shown.view} presence={maps.presence} selected={null} onSelect={ignore} finished />
      </div>
    </>
  );
}

/**
 * One team's bingo card with its tiles on: what they finished in full colour
 * on the green of a done square, with a tick; the rest of the card dimmed
 * behind it. Small multiples at laptop size, in finishing order, so the
 * difference between first and fourth is something you see before you
 * count it. Hover a square for its task.
 */
function BingoMini({ card }) {
  const { row, size, squares } = card;
  return (
    <li className={`bingo-mini${row.winner ? ' winner' : ''}${row.mine ? ' mine' : ''}`}>
      <span className="bs-name">
        {row.winner && <Crown />}
        <span className="name">{row.name}</span>
        {row.mine && <span className="you-tag">You</span>}
      </span>
      <span className="bs-sub">{card.done} of {size * size} tiles</span>
      <span
        className="bingo-mini-grid"
        style={{ gridTemplateColumns: `repeat(${size}, 1fr)` }}
        role="img"
        aria-label={`${row.name}: ${card.done} of ${size * size} tiles`}
      >
        {squares.map((sq) => (
          <span
            key={sq.i}
            className={sq.done ? 'done' : undefined}
            title={[sq.tile?.name, sq.done ? 'done' : 'not done'].filter(Boolean).join(' · ')}
          >
            {sq.tile && (
              <TileIcon
                slug={sq.tile.icon}
                fallback={<span className="bingo-mini-initial">{tileInitial(sq.tile.name ?? '')}</span>}
              />
            )}
            {sq.done && <span className="bs-mark">✓</span>}
          </span>
        ))}
      </span>
    </li>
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

/**
 * A finished battleships: both boards, side by side, each from the shooter's
 * chair (lib/history.js battleBoards) -- so the board under a team's name is
 * the fleet it was hunting, with its hits and misses, and the ships it never
 * found finally on show.
 *
 * The in-game board, so it reads the way the players remember it: every tile
 * with its picture, and on it what the shot did -- a hit filled green, a sunk
 * ship gone red, a miss dark water, each with a small mark in the corner. A
 * hull is an outline. The tiles the shooter never went for are on it too, now
 * that the game is over (20261207200000), but dimmed, so the shots still
 * stand out. Hover a square for its coordinate and its tile.
 *
 * Sized for a laptop, where the two boards sit side by side with pictures
 * big enough to read; on a phone they stack, one board to the width.
 */
function BattleBoards({ boards }) {
  return (
    <div className="history-full">
      <ul className="history-boards">
        {boards.map((b) => (
          <li key={b.shooter.id} className={`bs-side${b.shooter.winner ? ' winner' : ''}${b.shooter.mine ? ' mine' : ''}`}>
            <span className="bs-name">
              {b.shooter.winner && <Crown />}
              <span className="name">{b.shooter.name}</span>
              {b.shooter.mine && <span className="you-tag">You</span>}
            </span>
            <span className="bs-sub">firing at {b.target.name}</span>
            <span className="bs-sub">
              {b.shots} {b.shots === 1 ? 'shot' : 'shots'} · {b.hit.size} {b.hit.size === 1 ? 'hit' : 'hits'}
            </span>
            <BattleBoard board={b} />
          </li>
        ))}
      </ul>
      <p className="bs-legend" aria-hidden="true">
        <span><i className="bs-key hit" />Hit</span>
        <span><i className="bs-key sunk" />Sunk</span>
        <span><i className="bs-key miss" />Miss</span>
        <span><i className="bs-key hull" />Never hit</span>
      </p>
    </div>
  );
}

function BattleBoard({ board }) {
  const n = board.size;
  const label = `${board.target.name}: ${board.sunk} of ${board.ships.length} ships sunk by `
    + `${board.shooter.name}, in ${board.shots} shots`;
  return (
    <span
      className="bs-board"
      style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}
      role="img"
      aria-label={label}
    >
      {Array.from({ length: n * n }, (_, i) => {
        const sq = boardSquare(board, i);
        const cls = [
          sq.hull ? 'hull' : '',
          sq.shot === 'hit' ? (sq.sunk ? 'sunk' : 'hit') : '',
          sq.shot === 'miss' ? 'miss' : '',
          sq.tile ? 'art' : '',
          sq.tile && !sq.tile.seen ? 'unseen' : '',
        ].filter(Boolean).join(' ');
        const what = sq.shot === 'hit' ? (sq.sunk ? 'hit, sunk' : 'hit')
          : sq.shot === 'miss' ? 'miss'
            : sq.hull ? 'never hit'
              : sq.tile && !sq.tile.seen ? 'never locked in' : null;
        const title = [coordLabel(Math.floor(i / n) + 1, (i % n) + 1), sq.tile?.name, what]
          .filter(Boolean).join(' · ');
        return (
          <span key={i} className={cls || undefined} title={title}>
            {/* standIn: a tile nobody has drawn yet borrows the game's
                placeholder, as it did on the board itself. */}
            {sq.tile && <TileIcon slug={sq.tile.icon} standIn fallback={null} />}
            {sq.shot && (
              <span className="bs-mark">{sq.shot === 'miss' ? '○' : sq.sunk ? '☠' : '✸'}</span>
            )}
          </span>
        );
      })}
    </span>
  );
}
