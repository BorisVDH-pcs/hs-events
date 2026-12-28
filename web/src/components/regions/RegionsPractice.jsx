import { useMemo, useState } from 'react';
import { fromServer } from '../../lib/regions.js';
import { createPractice } from '../../lib/regionsPractice.js';
import PracticeFrame, { useCheers, usePractice } from '../practice/PracticeFrame.jsx';
import RegionsGame from './RegionsGame.jsx';

const COUNTDOWN_MS = 11_500;
const FINAL_MS = 3_599_000;

/**
 * A practice game of Region Bingo: the players' own screen (RegionsGame) on a
 * made-up event (lib/regionsPractice.js), for an organiser who wants to try
 * things without setting one up. See PracticeFrame.
 */
export default function RegionsPractice({ onLeave = null, teams: switchTeams = false }) {
  const practice = usePractice(createPractice);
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
  const cheers = useCheers(practice);
  const last = shown.events.find((e) => e.type === 'tile_completed' && e.team_id === teamId)?.payload.tile_id;
  const rival = sim.teams.find((t) => t.id !== teamId).id;

  return (
    <PracticeFrame
      practice={practice}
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
        playing && { icon: 'clan', label: 'Teammates cheer your last task', run: () => { for (const e of ['🔥', '👏']) sim.cheer(teamId, last, e, sim.mate(teamId)); }, off: !last },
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
            ? tileTools(() => sim.finishTask(teamId, tile.id), {
              one: sim.needsMore(teamId, sim.tileById.get(tile.id)) ? () => sim.handInOne(teamId, tile.id) : null,
            }) : null)}
          side={side}
          cheers={cheers}
        />
      )}
    </PracticeFrame>
  );
}
