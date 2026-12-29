import { useCallback, useEffect, useMemo, useState } from 'react';
import { fromServer } from '../../lib/regions.js';
import { boardFrom, createPractice } from '../../lib/regionsPractice.js';
import { adminListTiles, adminTileWorths, adminXpTiles, supabase } from '../../lib/supabase.js';
import PracticeFrame, { usePractice } from '../practice/PracticeFrame.jsx';
import RegionsGame from './RegionsGame.jsx';

const COUNTDOWN_MS = 11_500;
const FINAL_MS = 3_599_000;

/**
 * The newest Region Bingo that is not over, as a board to practise on; null
 * when there is none, or its board is not complete. Read from the server each
 * time and never kept in the site's files: teams may not know the tasks of
 * regions they have not opened, and the server only gives the whole board to
 * whoever may manage the event.
 */
async function loadBoard() {
  const { data, error } = await supabase.from('games').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  const game = data.find((g) => g.mode === 'regions' && g.status !== 'finished');
  if (!game) return null;
  const [rows, worths, xp] = await Promise.all([
    adminListTiles(game.id), adminTileWorths(game.id),
    // Without it these tiles ask for screenshots, which can be practised just as well.
    adminXpTiles(game.id).catch(() => null),
  ]);
  return boardFrom(game, rows, worths, xp?.tiles, xp?.loot);
}

/**
 * A practice game of Region Bingo: the players' own screen (RegionsGame) on a
 * made-up event (lib/regionsPractice.js) with the tiles of the real one, for
 * an organiser who wants to try things without setting one up. See PracticeFrame.
 * `load` is where the board comes from; the harness brings its own.
 */
export default function RegionsPractice({ load = loadBoard, ...props }) {
  const [loaded, setLoaded] = useState(null);
  useEffect(() => {
    let gone = false;
    load().then(
      (board) => ({ board, note: board ? `Tiles from ${board.name}.` : 'Made-up tasks: no event has a complete board yet.' }),
      () => ({ board: null, note: 'Made-up tasks: the event’s tiles could not be loaded.' }),
    ).then((next) => { if (!gone) setLoaded(next); });
    return () => { gone = true; };
  }, [load]);
  return loaded ? <Playing {...props} {...loaded} /> : <p>Loading game…</p>;
}

function Playing({ board, note, onLeave = null, teams: switchTeams = false }) {
  const practice = usePractice(useCallback((how) => createPractice({ ...how, board }), [board]));
  const { sim, teamId, version, refresh, running } = practice;
  const [captain, setCaptain] = useState(true);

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

  const { needsStart } = shown.view;
  const picking = running && needsStart;
  const playing = running && !needsStart;
  const rival = sim.teams.find((t) => t.id !== teamId).id;

  return (
    <PracticeFrame
      practice={practice}
      note={note}
      game={shown.game}
      onLeave={onLeave}
      switchTeams={switchTeams}
      onStart={() => setCaptain(true)}
      lead={picking && (
        <>
          <h3>You play as</h3>
          <div className="practice-choice">
            <button type="button" aria-pressed={captain} onClick={() => setCaptain(true)}>Captain</button>
            <button type="button" aria-pressed={!captain} onClick={() => setCaptain(false)}>Player</button>
          </div>
        </>
      )}
      rows={[
        picking && !captain && { icon: 'place', label: 'Your captain picks a region', run: () => sim.mateOpens(teamId) },
        playing && { icon: 'award', label: 'Finish a whole region', run: () => sim.finishRegion(teamId), off: !sim.canFinish(teamId) },
        playing && { icon: 'done', label: 'A teammate finishes a task', run: () => sim.mateFinishes(teamId), off: !sim.canFinish(teamId) },
        playing && { icon: 'activity', label: 'A teammate hands in a screenshot', run: () => sim.mateHandsIn(teamId), off: !sim.canHandIn(teamId) },
        playing && sim.counts && { icon: 'activity', label: 'A teammate gains XP or loot', run: () => sim.mateGains(teamId), off: !sim.canGain(teamId) },
        playing && { icon: 'place', label: 'A teammate opens a region', run: () => sim.mateOpens(teamId), off: !sim.canOpen(teamId) },
        playing && (sim.leads(teamId)
          ? { icon: 'standings', label: 'Another team takes the lead', run: () => sim.takeLead(rival) }
          : { icon: 'standings', label: 'Your team takes the lead', run: () => sim.takeLead(teamId) }),
        running && { icon: 'history', label: 'The final hour begins', run: () => sim.endIn(FINAL_MS) },
        running && { icon: 'history', label: 'Only 10 seconds left', run: () => sim.endIn(COUNTDOWN_MS) },
        running && { icon: 'finish', label: 'Skip to the end', run: () => sim.playToEnd() },
      ]}
    >
      {({ side, tileTools }) => (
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
          tileTools={(tile) => (running && tile.claim_status !== 'completed'
            ? tileTools(() => sim.finishTask(teamId, tile.id), tile.counter ? {
              gain: { label: { ehb: 'Gain some EHB', gp: 'Get a drop' }[tile.counter.metric] ?? 'Gain some XP', run: () => sim.gainSome(teamId, tile.id) },
            } : {
              one: sim.needsMore(teamId, sim.tileById.get(tile.id)) ? () => sim.handInOne(teamId, tile.id) : null,
            }) : null)}
          side={side}
        />
      )}
    </PracticeFrame>
  );
}
