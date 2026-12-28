import { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion.js';
import { isLadder, jumpFrom, movePath, resultText, LAST_TILE } from '../../lib/snakes.js';
import { tileProgressText } from '../../lib/tileProgress.js';
import Awards from '../Awards.jsx';
import EventFeed from '../EventFeed.jsx';
import TeamNameEditor from '../TeamNameEditor.jsx';
import StartTimeBadge from '../StartTimeBadge.jsx';
import TileIcon from '../TileIcon.jsx';
import TileInfo from '../TileInfo.jsx';
import SnakesBoard from './SnakesBoard.jsx';
import SnakesReplay, { useSnakesReplay } from './SnakesReplay.jsx';
import { RIDE_MS } from './JumpRide.jsx';
import FloatingCheers, { CheerButtons } from '../fun/Cheers.jsx';
import LootBeams from '../fun/LootBeam.jsx';
import { LeadBanner, useLead } from '../fun/Lead.jsx';
import { playTune } from '../../lib/tunes.js';
import { DICE_MS } from './BigDice.jsx';
import TileMoment, { useTileMoment } from '../fun/TileMoments.jsx';
import SnakesStandings from './SnakesStandings.jsx';
import SnakesTurnPanel from './SnakesTurnPanel.jsx';
import { usePlayerView } from '../../lib/playerView.js';

// How long a marker rests on each square it walks over, and how long it takes
// to slide down a snake. Kept in step with the transitions in styles.css.
const STEP_MS = 190;
const SLIDE_MS = 700;

/**
 * The player's view of a Snakes and Ladders game.
 *
 * Same three columns as the other modes: standings and feed on the left, the
 * board in the middle, and on the right the one thing my team can do next --
 * roll, or finish the tile it is standing on.
 *
 * Every move is the server's (snakes_roll and friends); this page only shows
 * it. The marker is walked there square by square from the move's
 * `team_moved` event, so a roll reads as a roll and a snake as a snake.
 *
 * `tileTools` and `side` are a practice game's: its buttons under the current
 * tile, and its controls in the right column. A real game passes neither.
 * `cheers` is applause for finished tiles (fun/Cheers.jsx), where there is any.
 */
export default function SnakesGame({
  game, teams, myTeamId, myRole, tiles, standings, jumps, events, evidence, onRefresh, tileTools, side = null, cheers = null,
}) {
  const { showBoard } = usePlayerView();
  const [selected, setSelected] = useState(null);  // a tile number pressed on the board
  const reduced = usePrefersReducedMotion();
  const { shown, sliding, riding, dice, moving } = useMarkerWalk(teams, events, reduced, myTeamId);

  const isPreparation = game.status === 'setup' || game.status === 'placement';
  const myTeam = teams.find((t) => t.id === myTeamId) ?? null;
  const lastMove = events.find((e) => e.type === 'team_moved' && e.team_id === myTeamId) ?? null;
  const petClaims = new Set(events
    .filter((e) => e.type === 'rollback_gained' && e.team_id === myTeamId && e.payload?.reason === 'pet')
    .map((e) => e.payload.claim_id));
  const onSelect = (n) => setSelected((s) => (s === n ? null : n));
  const browsing = selected != null && selected !== myTeam?.board_tile;

  // The tile finished, and the die that is free again. It is the whole team's
  // tile, so whose moment it is goes by who just sent something.
  const sent = useRef(0);
  const onMine = () => { sent.current = Date.now(); };
  const roll = useRef(null);
  const toTurn = () => {
    setSelected(null);
    showBoard();
    requestAnimationFrame(() => document.getElementById('snakes-turn-section')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const [moment, momentDone] = useTileMoment({
    tiles, scope: `${game.id}:${myTeamId}`, live: game.status === 'active' && Boolean(myTeamId),
    dress: ({ tile }) => {
      const big = Date.now() - sent.current < 15_000;
      sent.current = 0;
      return {
        big, worth: '✓', note: `Tile ${tile.position}`, lead: 'Your team can roll!',
        action: { label: 'Roll the die', run: () => { toTurn(); roll.current?.(); } }, onLook: toTurn,
      };
    },
  });
  const replay = useSnakesReplay({ game, refreshKey: events?.[0]?.id ?? null });

  // My team rolls, or is off to a snake or a ladder: the board has to be on
  // screen for it.
  const [lead, leadDone] = useLead({
    standings, myTeamId, scope: `${game.id}:${myTeamId}`, live: game.status === 'active', score: (s) => s.board_tile,
  });
  const mineRides = Boolean(riding[myTeamId]) || Boolean(dice);
  useEffect(() => {
    if (!mineRides || document.querySelector('[role="dialog"], dialog[open]') || document.activeElement?.matches?.('input, textarea')) return;
    document.querySelector('#snakes-board-section .snakes-stage')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [mineRides]);

  // In the single-column layout the square's panel opens under the board,
  // which on a tablet can be most of a screen below the square pressed. Bring
  // it into view -- only as far as needed, so a press near the bottom of the
  // board scrolls a little and one near the top a bit more.
  const browseRef = useRef(null);
  useEffect(() => {
    if (!browsing || !browseRef.current) return;
    if (!window.matchMedia?.('(max-width: 1100px)').matches) return;
    browseRef.current.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }, [browsing, selected, reduced]);

  const board = (revealed) => (
    <SnakesBoard
      tiles={tiles}
      teams={teams}
      myTeamId={myTeamId}
      jumps={jumps}
      shown={shown}
      sliding={sliding}
      riding={riding}
      dice={dice}
      moving={moving}
      selected={selected}
      onSelect={onSelect}
      revealed={revealed}
    />
  );

  if (isPreparation) {
    return (
      <>
        {myTeamId && <StartTimeBadge startsAt={game.starts_at} mode={game.mode} />}
        {myRole === 'captain' && myTeam && (
          <section className="card">
            <h2>Your team</h2>
            <TeamNameEditor team={myTeam} onRenamed={() => onRefresh?.()} />
          </section>
        )}
        <section className="card">
          <h2>{game.name}</h2>
          <p className="muted">
            Roll the die, do the task you land on, roll again. Ladders take you up, snakes take you
            down. The first to complete tile 100 wins.
          </p>
        </section>
        <section className="boards snakes-prep" id="snakes-board-section">{board(false)}</section>
        <EventFeed events={events} teams={teams} myTeamId={myTeamId} />
      </>
    );
  }

  const result = resultText(game, teams);
  const podium = standings.filter((s) => s.board_tile > 0).slice(0, 3).map((s) => ({
    s: { place: s.place, name: s.team_name }, shown: `Tile ${s.board_tile}`, mine: s.team_id === myTeamId,
  }));

  return (
    <>
      {moment && <TileMoment key={moment.id} moment={moment} cheers={cheers} onDone={momentDone} />}
      {lead && !moment?.big && !moving && <LeadBanner name={lead} onDone={leadDone} />}
      <LootBeams tiles={tiles} scope={`${game.id}:${myTeamId}`} live={game.status === 'active' && !moving} />
      <FloatingCheers cheers={cheers} />
      {result && !replay.holding && <p className="banner">{result}</p>}
      {replay.frames.length > 0 && (
        <SnakesReplay
          key={game.id} replay={replay} teams={teams} tiles={tiles} jumps={jumps} myTeamId={myTeamId} podium={podium}
          winner={teams.find((t) => t.id === game.winner_team_id)}
        />
      )}
      {game.status === 'finished' && !replay.holding && (
        <Awards
          game={game} refreshKey={events?.[0]?.id} winner={teams.find((t) => t.id === game.winner_team_id)?.name}
          podium={podium}
        />
      )}

      <section className="boards">
        <div className="board-layout">
          <div className={`feed-col${replay.holding ? ' held' : ''}`}>
            <div id="snakes-standings-section">
              <SnakesStandings standings={standings} myTeamId={myTeamId} onFind={(n) => { setSelected(n); showBoard(); }} />
            </div>
            <EventFeed events={events} teams={teams} myTeamId={myTeamId} />
          </div>

          <div className="board-col" id="snakes-board-section">
            <div className="tabs board-tabs snakes-tabs">
              <button className="on" aria-current="true">
                Board{myTeam && !moving ? ` · ${myTeam.board_tile ? `tile ${myTeam.board_tile}` : 'at Start'}` : ''}
              </button>
              {myTeam?.board_tile > 0 && (
                <button onClick={() => setSelected(myTeam.board_tile)}>Find my team</button>
              )}
            </div>
            {board(true)}
          </div>

          {/* On a wide screen this is the right-hand column, and a square
              pressed to read takes the turn panel's place. Below 1100px the
              column dissolves (styles.css, .snakes-side): the turn panel goes
              above the board, so a player arriving from Discord sees their
              task before 100 squares, and a square pressed to read opens just
              under the board, next to where it was pressed. */}
          <div className={`side-col snakes-side${browsing ? ' browsing' : ''}`}>
            <div className="snakes-turn-slot">
              <SnakesTurnPanel
                game={game}
                team={myTeam}
                tiles={tiles}
                evidence={evidence}
                lastMove={lastMove}
                petClaims={petClaims}
                onRefresh={onRefresh}
                tileTools={(tile) => tileTools?.(tile, onMine)}
                onMine={onMine}
                rollRef={roll}
                moving={moving}
                throwing={Boolean(dice)}
                cheers={cheers}
              />
            </div>
            {browsing && (
              <div className="snakes-browse-slot" ref={browseRef}>
                <SnakesTilePanel
                  position={selected}
                  tile={tiles.find((t) => t.position === selected) ?? null}
                  jumps={jumps}
                  teams={teams}
                  myTeamId={myTeamId}
                  onClose={() => setSelected(null)}
                />
              </div>
            )}
            {side}
          </div>
        </div>
      </section>
    </>
  );
}

/**
 * A square someone pressed to read, that is not where my team stands. The
 * whole board is open to read; only the square you are on takes screenshots.
 *
 * A snake's head or a ladder's foot has no task, so it gets a few words about
 * where it leads instead.
 */
function SnakesTilePanel({ position, tile, jumps, teams, myTeamId, onClose }) {
  const jump = jumpFrom(jumps, position);
  if (jump || !tile) {
    const up = jump && isLadder(jump);
    return (
      <section className="bingo-tile-panel" aria-labelledby="snakes-tile-title">
        <div className="bingo-tile-head snakes-jump-head">
          <div className="slot-art snakes-jump-art" aria-hidden="true">{jump ? (up ? '🪜' : '🐍') : position}</div>
          <div>
            <h2 id="snakes-tile-title">
              {jump ? (up ? 'Bottom of a ladder' : 'A snake’s head') : `Tile ${position}`}
            </h2>
            <p className="muted">Tile {position}</p>
          </div>
          <button className="ghost" onClick={onClose} aria-label="Close tile">Close</button>
        </div>
        {jump ? (
          <p className={up ? 'snakes-ladder-note' : 'snakes-head-note'}>
            {up
              ? `Land here and you climb straight up to tile ${jump.to}.`
              : `Land here and you slide straight down to tile ${jump.to}.`}
            {' '}There is no task on this tile — nobody ever stops on it.
          </p>
        ) : (
          <p className="muted">This tile has no task yet.</p>
        )}
      </section>
    );
  }

  const here = teams.filter((t) => t.board_tile === tile.position);
  const done = tile.claim_status === 'completed';
  return (
    <section className="bingo-tile-panel" aria-labelledby="snakes-tile-title">
      <div className="bingo-tile-head">
        <div className="slot-art">
          <TileIcon slug={tile.icon} fallback={<span className="slot-art-coord">{tile.position}</span>} />
        </div>
        <div>
          <h2 id="snakes-tile-title">
            {tile.name}
            <TileInfo tile={tile} />
          </h2>
          <p className="muted">
            Tile {tile.position}
            {done ? ' · Your team completed it ✓' : tile.evidence_count > 0 ? ` · ${tileProgressText(tile)}` : ''}
          </p>
        </div>
        <button className="ghost" onClick={onClose} aria-label="Close tile">Close</button>
      </div>
      {tile.position === LAST_TILE && (
        <p className="snakes-finish-note">The finish. The first team to complete it wins.</p>
      )}
      {here.length > 0 && (
        <p className="muted">
          On this tile now: {here.map((t) => t.name + (t.id === myTeamId ? ' (you)' : '')).join(', ')}.
        </p>
      )}
      <p className="muted">
        You can read any tile. Screenshots go on the tile your team is standing on.
      </p>
    </section>
  );
}

/**
 * Where to draw each team's marker right now.
 *
 * The server answers a roll with the square the team ends on, but a marker
 * that jumps there tells nobody what happened. So when a team's newest
 * `team_moved` event changes, its marker is walked along movePath(payload):
 * a square at a time for the die, a slide down each snake. Every other change
 * -- the first load, a missed event, reduced motion -- puts it straight where
 * the server says.
 *
 * Returns { shown, sliding, riding }: tile per team id, which markers are on a
 * slide (SnakesBoard gives those a longer transition), and which are on a snake
 * or a ladder, whose ride JumpRide draws. My own team's roll is thrown on the
 * board first: `dice`, { id, value, by }, and `moving` until it is where it goes.
 */
function useMarkerWalk(teams, events, reduced, myTeamId) {
  const [shown, setShown] = useState(
    () => Object.fromEntries(teams.map((t) => [t.id, t.board_tile ?? 0])),
  );
  const [sliding, setSliding] = useState({});
  const [riding, setRiding] = useState({});
  const [dice, setDice] = useState(null);
  const [moving, setMoving] = useState(false);
  const seen = useRef(null);       // team id -> id of the move last seen
  const target = useRef({});       // team id -> where the server has it
  const timers = useRef(new Map()); // team id -> the walk's pending timeout

  useEffect(() => () => {
    for (const id of timers.current.values()) clearTimeout(id);
  }, []);

  useEffect(() => {
    const latest = new Map();
    for (const e of events) {
      if (e.type === 'team_moved' && e.team_id && !latest.has(e.team_id)) latest.set(e.team_id, e);
    }
    const first = seen.current === null;
    const before = seen.current ?? new Map();
    seen.current = new Map([...latest].map(([team, e]) => [team, e.id]));

    const put = (id, tile, slide = false) => {
      setShown((s) => (s[id] === tile ? s : { ...s, [id]: tile }));
      setSliding((s) => (Boolean(s[id]) === slide ? s : { ...s, [id]: slide }));
    };

    const ride = (id, step) => setRiding((s) => {
      if (!step && !s[id]) return s;
      const { [id]: _gone, ...rest } = s;
      return step ? { ...rest, [id]: { id: `${id}-${step.from}-${Date.now()}`, from: step.from, to: step.tile } } : rest;
    });

    const walk = (id, steps, roll = null) => {
      clearTimeout(timers.current.get(id));
      let i = 0;
      const next = () => {
        ride(id, null);
        if (i >= steps.length) {
          timers.current.delete(id);
          put(id, target.current[id]);
          if (id === myTeamId) setMoving(false);
          return;
        }
        const step = steps[i++];
        if (step.from) {
          // The board hides its own token meanwhile, which is put where it comes out.
          const kind = step.tile > step.from ? 'ladder' : 'snake';
          ride(id, step);
          put(id, step.tile);
          if (id === myTeamId) playTune(kind);
          timers.current.set(id, setTimeout(next, RIDE_MS[kind]));
          return;
        }
        put(id, step.tile, step.kind === 'slide');
        timers.current.set(id, setTimeout(next, step.kind === 'slide' ? SLIDE_MS : STEP_MS));
      };
      if (id !== myTeamId) { next(); return; }
      setMoving(true);
      if (!roll?.value) { setDice(null); next(); return; }
      setDice(roll);
      timers.current.set(id, setTimeout(() => { setDice(null); next(); }, DICE_MS));
    };

    for (const t of teams) {
      const to = t.board_tile ?? 0;
      target.current[t.id] = to;
      const e = latest.get(t.id);
      const fresh = !first && e && before.get(t.id) !== e.id && Number(e.payload?.to) === to;
      if (fresh && !reduced) walk(t.id, movePath(e.payload), e.payload.kind === 'roll' && !e.payload.long_skip
        ? { id: e.id, value: Number(e.payload.dice?.[0]), by: e.payload.by_name ?? null } : null);
      else if (!timers.current.has(t.id)) put(t.id, to);
    }
  }, [teams, events, reduced, myTeamId]);

  return { shown, sliding, riding, dice, moving };
}
