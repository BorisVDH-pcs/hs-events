import { useMemo } from 'react';
import { LAST_TILE } from '../../lib/snakes.js';
import { createPractice } from '../../lib/snakesPractice.js';
import PracticeFrame, { useCheers, usePractice } from '../practice/PracticeFrame.jsx';
import SnakesGame from './SnakesGame.jsx';

/** A practice game of Snakes and Ladders: SnakesGame on a made-up event (lib/snakesPractice.js). See PracticeFrame. */
export default function SnakesPractice({ onLeave = null, teams: switchTeams = false }) {
  const practice = usePractice(createPractice);
  const { sim, teamId, version, refresh, running } = practice;

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => ({
    game: sim.game,
    teams: sim.teams,
    tiles: sim.tilesFor(teamId),
    standings: sim.standings(),
    events: sim.eventsFor(teamId),
    evidence: sim.evidenceFor(teamId),
  }), [sim, teamId, version]);
  const at = shown.teams.find((t) => t.id === teamId).board_tile;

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
        sim.canRoll(teamId)
          ? { icon: 'play', label: 'A teammate rolls the die', run: () => sim.takeTurn(teamId) }
          : { icon: 'done', label: 'A teammate finishes the tile', run: () => sim.takeTurn(teamId) },
        sim.canHandInOne(teamId) && { icon: 'activity', label: 'A teammate hands in a screenshot', run: () => sim.handInTile(teamId, sim.mate(teamId)) },
        { icon: 'clan', label: 'Teammates cheer your last tile', run: () => { for (const e of ['🔥', '👏']) sim.cheer(teamId, last, e, sim.mate(teamId)); }, off: !last },
        sim.leads(teamId)
          ? { icon: 'standings', label: 'Another team takes the lead', run: () => sim.takeLead(rival), off: at >= LAST_TILE - 1 }
          : { icon: 'standings', label: 'Your team takes the lead', run: () => sim.takeLead(teamId) },
        { icon: 'track', label: 'Land on a ladder', run: () => sim.landOn(teamId, true) },
        { icon: 'activity', label: 'Land on a snake', run: () => sim.landOn(teamId, false) },
        { icon: 'history', label: 'Get a rollback', run: () => sim.giveRollback(teamId) },
        { icon: 'place', label: `Go to tile ${LAST_TILE}`, run: () => sim.goTo(teamId, LAST_TILE), off: at === LAST_TILE },
        { icon: 'finish', label: 'Skip to the end', run: () => sim.playToEnd() },
      ] : []}
    >
      {({ side, tileTools }) => (
        <SnakesGame
          key={`${shown.game.id}:${teamId}`}
          game={shown.game}
          teams={shown.teams}
          myTeamId={teamId}
          myRole="captain"
          tiles={shown.tiles}
          standings={shown.standings}
          jumps={sim.jumps}
          events={shown.events}
          evidence={shown.evidence}
          onRefresh={refresh}
          tileTools={(_tile, onMine) => (running && !sim.canRoll(teamId)
            ? tileTools(() => { onMine(); sim.finishTile(teamId); }, {
              one: sim.canHandInOne(teamId) ? () => sim.handInTile(teamId) : null,
            }) : null)}
          side={side}
          cheers={cheers}
        />
      )}
    </PracticeFrame>
  );
}
