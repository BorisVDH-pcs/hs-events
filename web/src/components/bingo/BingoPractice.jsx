import { useMemo } from 'react';
import { createPractice } from '../../lib/bingoPractice.js';
import PracticeFrame, { usePractice } from '../practice/PracticeFrame.jsx';
import BingoGame from './BingoGame.jsx';

const COUNTDOWN_MS = 10_000;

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

  return (
    <PracticeFrame
      practice={practice}
      game={shown.game}
      onLeave={onLeave}
      switchTeams={switchTeams}
      rows={running ? [
        { icon: 'award', label: 'Finish a whole row or column', run: () => sim.finishLine(teamId) },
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
            ? tileTools(() => sim.finishTask(teamId, tile.id)) : null)}
          side={side}
        />
      )}
    </PracticeFrame>
  );
}
