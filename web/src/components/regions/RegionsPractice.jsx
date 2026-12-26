import { useCallback, useEffect, useMemo, useState } from 'react';
import { GameServerContext } from '../../lib/gameServer.js';
import { fromServer } from '../../lib/regions.js';
import { createPractice } from '../../lib/regionsPractice.js';
import MoreMenu from '../MoreMenu.jsx';
import RegionsGame from './RegionsGame.jsx';
import './practice.css';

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

  return (
    <GameServerContext.Provider value={server}>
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
        />
        <div className="view-as-banner practice-bar" role="region" aria-label="Practice game">
          <p className="view-as-text">
            <b>Practice game.</b>{' '}
            <span className="view-as-long">Only you see this, and nothing is saved.</span>
            <span className="view-as-short">Nothing is saved.</span>
          </p>
          <div className="view-as-actions">
            <MoreMenu
              className="ghost" label="Make something happen" disabled={!running}
              items={[
                needsStart && !captain && {
                  key: 'first', label: 'Your captain picks a region', onSelect: act(() => sim.mateOpens(teamId)),
                },
                needsStart && {
                  key: 'role', label: captain ? 'Be a player, not the captain' : 'Be the captain',
                  note: 'Only the captain picks the first region', onSelect: () => setCaptain((c) => !c),
                },
                {
                  key: 'task', label: 'A teammate finishes a task', disabled: !sim.canFinish(teamId),
                  onSelect: act(() => sim.mateFinishes(teamId)),
                },
                !needsStart && {
                  key: 'open', label: 'A teammate opens a region', disabled: !sim.canOpen(teamId),
                  note: sim.canOpen(teamId) ? null : 'Your team has no pick to spend yet',
                  onSelect: act(() => sim.mateOpens(teamId)),
                },
                { key: 'rival', label: 'Another team makes a move', onSelect: act(rival) },
                {
                  key: 'clock', label: 'The time runs out in 10 seconds',
                  onSelect: act(() => sim.endIn(COUNTDOWN_MS)),
                },
                {
                  key: 'end', label: 'Skip to the end', note: 'Every team plays on until the time is up',
                  onSelect: act(() => sim.playToEnd()),
                },
              ]}
            >
              Make something happen
            </MoreMenu>
            <MoreMenu
              className="ghost" label="New game" title="Start a new practice game"
              items={[
                { key: 'random', label: 'At a random point', onSelect: () => start('random') },
                { key: 'start', label: 'At the very start', note: 'You pick the first region', onSelect: () => start('start') },
                { key: 'halfway', label: 'Halfway', onSelect: () => start('halfway') },
                { key: 'late', label: 'Close to the end', onSelect: () => start('late') },
              ]}
            >
              New game
            </MoreMenu>
            {switchTeams && (
              <select aria-label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                {sim.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            )}
            {onLeave && <button type="button" className="primary" onClick={onLeave}>Leave</button>}
          </div>
        </div>
      </div>
    </GameServerContext.Provider>
  );
}
