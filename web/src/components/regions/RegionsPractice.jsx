import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { GameServerContext } from '../../lib/gameServer.js';
import { fromServer } from '../../lib/regions.js';
import { createPractice } from '../../lib/regionsPractice.js';
import Icon, { SectionTitle } from '../Icon.jsx';
import { Sheet, useNarrow } from '../PhoneSheet.jsx';
import part from '../part.jsx';
import useEventStart from '../../hooks/useEventStart.js';
import RegionsGame from './RegionsGame.jsx';
import './practice.css';

const EventStart = part(() => import('../fun/EventStart.jsx'));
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
 * things without setting one up. It opens somewhere in the middle, and its
 * controls make a teammate do something or the time run out: a card beside the
 * map, or on a phone a sheet, so that nothing lies over the game.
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

  // A game begun at the start has the opening of one.
  const opening = useEventStart({ game: shown.game, enabled: true, within: 60_000 });

  const { needsStart } = shown.view;

  const tileTools = (tile) => (running && tile.claim_status !== 'completed' ? (
    <div className="practice-tools">
      <button type="button" onClick={act(() => sim.finishTask(teamId, tile.id))}>Finish this task</button>
      <span className="muted">Practice only: no screenshot needed. Uploading one works too, and stays on this device.</span>
    </div>
  ) : null);

  // A press puts the phone's sheet away, so that what it did can be seen.
  const press = (fn) => () => { setOpen(false); fn(); refresh(); };
  const row = (icon, label, fn, off = false) => (
    <li>
      <button type="button" disabled={off} onClick={press(fn)}>
        <span className="icon"><Icon name={icon} size={20} /></span>
        {label}
      </button>
    </li>
  );
  const controls = (
    <div className="practice-controls">
      {needsStart && running && (
        <>
          <h3>You play as</h3>
          <div className="practice-choice">
            <button type="button" aria-pressed={captain} onClick={() => setCaptain(true)}>Captain</button>
            <button type="button" aria-pressed={!captain} onClick={() => setCaptain(false)}>Player</button>
          </div>
        </>
      )}
      {running ? (
        <>
          <h3>Make it happen</h3>
          <ul>
            {needsStart ? (
              !captain && row('place', 'Your captain picks a region', () => sim.mateOpens(teamId))
            ) : (
              <>
                {row('award', 'Finish a whole region', () => sim.finishRegion(teamId), !sim.canFinish(teamId))}
                {row('done', 'A teammate finishes a task', () => sim.mateFinishes(teamId), !sim.canFinish(teamId))}
                {row('place', 'A teammate opens a region', () => sim.mateOpens(teamId), !sim.canOpen(teamId))}
              </>
            )}
            {row('history', 'Only 10 seconds left', () => sim.endIn(COUNTDOWN_MS))}
            {row('finish', 'Skip to the end', () => sim.playToEnd())}
          </ul>
        </>
      ) : <p className="muted">This game is over. Start another one:</p>}
      <h3>New game</h3>
      <div className="practice-choice">
        {[['random', 'Random'], ['start', 'Start'], ['halfway', 'Halfway'], ['late', 'Late']].map(([stage, label]) => (
          <button key={stage} type="button" onClick={press(() => start(stage))}>{label}</button>
        ))}
      </div>
    </div>
  );

  return (
    <GameServerContext.Provider value={server}>
      <div className="practice-bar" role="region" aria-label="Practice game">
        <p>{narrow ? 'Nothing is saved' : <><b>Practice game</b> Only you see this, and nothing is saved.</>}</p>
        {narrow && <button type="button" className="ghost" onClick={() => setOpen(true)}>Controls</button>}
        {switchTeams && (
          <select aria-label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            {sim.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        )}
        {onLeave && <button type="button" className="ghost" onClick={onLeave}>Leave</button>}
      </div>
      {open && narrow && (
        <Sheet label="Practice controls" onClose={() => setOpen(false)}>
          <div className="sheet-head">
            <h2><SectionTitle icon="configure">Practice controls</SectionTitle></h2>
            <button type="button" className="ghost" onClick={() => setOpen(false)}>Close</button>
          </div>
          {controls}
        </Sheet>
      )}
      {opening.show && (
        <Suspense fallback={null}>
          <EventStart
            game={shown.game} teams={sim.teams} myTeamId={teamId} uid={`${teamId}-0`} countdown onDone={opening.done}
          />
        </Suspense>
      )}
      <div className={`game-body practice${opening.landing ? ' just-started' : ''}`}>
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
          side={narrow ? null : (
            <section className="bingo-tile-panel practice-side" aria-labelledby="practice-title">
              <h2 id="practice-title"><SectionTitle icon="configure">Practice controls</SectionTitle></h2>
              {controls}
            </section>
          )}
        />
      </div>
    </GameServerContext.Provider>
  );
}
