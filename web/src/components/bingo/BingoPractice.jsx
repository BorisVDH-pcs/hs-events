import { useMemo } from 'react';
import { createPractice } from '../../lib/bingoPractice.js';
import PracticeFrame, { useCheers, usePractice } from '../practice/PracticeFrame.jsx';
import BingoGame from './BingoGame.jsx';

const COUNTDOWN_MS = 11_500;
const FINAL_MS = 3_599_000;

/** A practice game of Bingo: BingoGame on a made-up event (lib/bingoPractice.js). See PracticeFrame. */
export default function BingoPractice({ onLeave = null, teams: switchTeams = false }) {
  const practice = usePractice(createPractice);
  const { sim, teamId, version, refresh, running } = practice;

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => ({
    game: sim.game,
    tiles: sim.tilesFor(teamId),
    standings: sim.standings(),
    events: sim.eventsFor(teamId),
    evidence: sim.evidenceFor(teamId),
  }), [sim, teamId, version]);

  const cheers = useCheers(practice);
  const last = shown.events.find((e) => e.type === 'tile_completed' && e.team_id === teamId)?.payload.tile_id;
  const rival = sim.teams.find((t) => t.id !== teamId).id;

  return (
    <PracticeFrame
      practice={practice}
      game={shown.game}
      onLeave={onLeave}
      switchTeams={switchTeams}
      rows={running ? [
        { icon: 'activity', label: 'A teammate hands in a screenshot', run: () => sim.mateHandsIn(teamId) },
        sim.leads(teamId)
          ? { icon: 'standings', label: 'Another team takes the lead', run: () => sim.takeLead(rival, sim.mate(rival)) }
          : { icon: 'standings', label: 'Your team takes the lead', run: () => sim.takeLead(teamId, sim.mate(teamId)) },
        { icon: 'clan', label: 'Teammates cheer your last tile', run: () => { for (const e of ['🔥', '👏']) sim.cheer(teamId, last, e, sim.mate(teamId)); }, off: !last },
        { icon: 'history', label: 'The final hour begins', run: () => sim.endIn(FINAL_MS) },
        { icon: 'award', label: 'Finish your whole card', run: () => sim.finishCard(teamId) },
        { icon: 'done', label: 'A teammate finishes a tile', run: () => sim.mateFinishes(teamId) },
        { icon: 'history', label: 'Only 10 seconds left', run: () => sim.endIn(COUNTDOWN_MS) },
        { icon: 'finish', label: 'Skip to the end', run: () => sim.playToEnd() },
      ] : []}
    >
      {({ side, tileTools }) => (
        <BingoGame
          key={`${shown.game.id}:${teamId}`}
          game={shown.game}
          teams={sim.teams}
          myTeamId={teamId}
          myRole="captain"
          tiles={shown.tiles}
          standings={shown.standings}
          events={shown.events}
          evidence={shown.evidence}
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
