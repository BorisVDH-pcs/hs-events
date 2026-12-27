import { useCallback, useEffect, useMemo, useState } from 'react';
import { GameServerContext } from '../../lib/gameServer.js';
import { fromServer } from '../../lib/regions.js';
import { createPractice } from '../../lib/regionsPractice.js';
import { Sheet, useNarrow } from '../PhoneSheet.jsx';
import RegionsGame from './RegionsGame.jsx';
import './practice.css';

const LAYOUT = new URLSearchParams(window.location.search).get('layout') ?? 'A';
const COUNTDOWN_MS = 10_000;

/** What a made-up screenshot looks like, or the picture that was picked. */
function urlFor(file, label) {
  if (file) return URL.createObjectURL(file);
  const words = label.replace(/[<>&]/g, '');
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">
    <rect width="320" height="200" fill="#2a2a2c"/><g font-family="system-ui" text-anchor="middle">
    <text x="160" y="96" fill="#8a8a8f" font-size="16">Practice screenshot</text>
    <text x="160" y="124" fill="#f2c14e" font-size="13">${words}</text></g></svg>`)}`;
}

const newGame = (stage) => createPractice({ stage, urlFor });

/**
 * A practice game of Region Bingo: the players' own screen (RegionsGame) on a
 * made-up event (lib/regionsPractice.js), for an organiser who wants to try
 * things without setting one up. It opens somewhere in the middle, and the bar
 * at the bottom makes the other players do something, or the time run out.
 *
 * Nothing leaves the page and nothing is kept: see lib/practice.js.
 *
 *   onLeave   back to where it was opened
 *   teams     also offer the other teams' screens (the harness)
 */
export default function RegionsPractice({ onLeave = null, teams: switchTeams = false }) {
  const [sim, setSim] = useState(() => newGame('random'));
  const [teamId, setTeamId] = useState(sim.me);
  const [captain, setCaptain] = useState(true);
  // The game changes in place; a new number is what draws it again.
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const [open, setOpen] = useState(false);
  const narrow = useNarrow();

  const server = useMemo(() => sim.serverFor(teamId), [sim, teamId]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => ({
    game: sim.game,
    view: fromServer(sim.board(teamId, captain)),
    standings: sim.standingsFor(teamId),
    events: sim.eventsFor(teamId),
    evidence: sim.evidenceFor(teamId),
  }), [sim, teamId, captain, version]);

  const actions = useMemo(() => {
    const then = (fn) => async (...args) => { const out = fn(...args); refresh(); return out; };
    return {
      pick: then((key) => sim.pick(teamId, key, captain)),
      openTile: then((tileId) => sim.openTile(teamId, tileId)),
      settle: then(() => sim.settle()),
    };
  }, [sim, teamId, captain, refresh]);

  const start = (stage) => {
    setSim(newGame(stage));
    setCaptain(true);
    window.scrollTo({ top: 0 });
  };
  const act = (fn) => () => { fn(); refresh(); };

  // The clock runs on while nobody presses anything, and time may run out
  // between drawing a button and pressing it.
  const [, tick] = useState(0);
  const { status, ends_at: endsAt } = shown.game;
  useEffect(() => {
    if (status !== 'active') return undefined;
    const id = setTimeout(() => tick((n) => n + 1), Math.min(2 ** 31 - 1, Math.max(0, Date.parse(endsAt) - Date.now())));
    return () => clearTimeout(id);
  }, [status, endsAt]);
  const running = status === 'active' && Date.parse(endsAt) > Date.now();

  const { needsStart } = shown.view;
  const others = sim.teams.filter((t) => t.id !== teamId);
  const rival = () => {
    const order = others.map((t) => [Math.random(), t.id]).sort((a, b) => a[0] - b[0]);
    order.some(([, id]) => sim.move(id));
  };

  const tileTools = (tile) => (running && tile.claim_status !== 'completed' ? (
    <div className="practice-tools">
      <button type="button" onClick={act(() => sim.finishTask(teamId, tile.id))}>Finish this task</button>
      <span className="muted">Practice only: no screenshot needed. Uploading one works too, and stays on this device.</span>
    </div>
  ) : null);

  const button = (label, onClick, disabled = false) => (
    <button type="button" disabled={disabled} onClick={() => { setOpen(false); onClick(); }}>{label}</button>
  );
  const controls = (
    <div className="practice-controls">
      <h3>Your team</h3>
      <div>
        {needsStart ? (
          <>
            {button(captain ? 'Be a player' : 'Be the captain', () => setCaptain((c) => !c), !running)}
            {button('Captain picks a region', act(() => sim.mateOpens(teamId)), !running || captain)}
          </>
        ) : (
          <>
            {button('Finish a task', act(() => sim.mateFinishes(teamId)), !running || !sim.canFinish(teamId))}
            {button('Open a region', act(() => sim.mateOpens(teamId)), !running || !sim.canOpen(teamId))}
          </>
        )}
      </div>
      <h3>Other teams</h3>
      <div>{button('Make a move', act(rival), !running)}</div>
      <h3>Clock</h3>
      <div>
        {button('10 seconds left', act(() => sim.endIn(COUNTDOWN_MS)), !running)}
        {button('Skip to the end', act(() => sim.playToEnd()), !running)}
      </div>
      <h3>New game</h3>
      <div>
        {button('Random point', () => start('random'))}
        {button('The start', () => start('start'))}
        {button('Halfway', () => start('halfway'))}
        {button('Near the end', () => start('late'))}
      </div>
    </div>
  );

  return (
    <GameServerContext.Provider value={server}>
      {LAYOUT === 'A' && (
        <div className="practice-bar" role="region" aria-label="Practice game">
          <p>{narrow ? 'Nothing is saved' : <><b>Practice game</b> Only you see this, and nothing is saved.</>}</p>
          {narrow && <button type="button" className="ghost" onClick={() => setOpen(true)}>Controls</button>}
          {onLeave && <button type="button" className="ghost" onClick={onLeave}>Leave</button>}
        </div>
      )}
      {LAYOUT === 'B' && (
        <button type="button" className="practice-pill" onClick={() => setOpen((o) => !o)}>Practice</button>
      )}
      {open && narrow && (
        <Sheet label="Practice controls" className="practice-sheet" onClose={() => setOpen(false)}>
          <div className="sheet-head"><h2>Practice controls</h2>
            <button type="button" className="ghost" onClick={() => setOpen(false)}>Close</button></div>
          {controls}
          {LAYOUT === 'B' && onLeave && <button type="button" className="ghost practice-leave" onClick={onLeave}>Leave practice</button>}
        </Sheet>
      )}
      {open && !narrow && LAYOUT === 'B' && (
        <section className="card practice-pop"><div className="sheet-head"><h2>Practice controls</h2>
          <button type="button" className="ghost" onClick={() => setOpen(false)}>Close</button></div>{controls}
          {onLeave && <button type="button" className="ghost practice-leave" onClick={onLeave}>Leave practice</button>}</section>
      )}
      <div className="game-body practice">
        <RegionsGame
          key={`${shown.game.id}:${teamId}`}
          game={shown.game}
          teams={sim.teams}
          myTeamId={teamId}
          myRole={captain ? 'captain' : 'member'}
          view={shown.view}
          standings={shown.standings}
          events={shown.events}
          evidence={shown.evidence}
          actions={actions}
          onRefresh={refresh}
          tileTools={tileTools}
          side={!narrow && LAYOUT === 'A' ? <section className="card practice-side"><h2>Practice controls</h2>{controls}</section> : null}
        />
      </div>
    </GameServerContext.Provider>
  );
}
