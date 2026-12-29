import { useMemo } from 'react';
import { snakesFrames } from '../../lib/gameReplay.js';
import { LAST_TILE } from '../../lib/snakes.js';
import GameReplay, { useGameReplay } from '../fun/GameReplay.jsx';
import SnakesBoard from './SnakesBoard.jsx';

export const useSnakesReplay = ({ game, refreshKey }) => useGameReplay({
  game, refreshKey, types: ['team_moved'],
  build: (events) => snakesFrames({ events, startedAt: game.started_at }),
});

/** How a finished Snakes and Ladders went: the teams racing over the board. See GameReplay. */
export default function SnakesReplay({ replay, teams, tiles, jumps, myTeamId, podium, winner }) {
  // The board as it was before anybody had done anything.
  const bare = useMemo(() => tiles.map((t) => ({ ...t, claim_status: null, evidence_count: 0 })), [tiles]);
  const at = (f, id) => f?.points[id] ?? 0;
  return (
    <GameReplay
      replay={replay} teams={teams} myTeamId={myTeamId} podium={podium} winner={winner}
      points={at} shown={(f, id) => (at(f, id) ? `Tile ${at(f, id)}` : 'Start')} top={LAST_TILE}
      news={(f) => f.jump && {
        teamId: f.jump.teamId, text: `${f.jump.ladder ? 'climbed a ladder' : 'hit a snake'}: ${f.jump.from} to ${f.jump.to}`,
      }}
    >
      {(now, over) => (
        <div className="replay-track" inert>
          <SnakesBoard
            tiles={bare} teams={teams} myTeamId={myTeamId} jumps={jumps} moving revealed={false} showStart={false}
            shown={now?.points ?? {}} sliding={now?.jump ? { [now.jump.teamId]: true } : {}}
            hot={over ? null : now?.jump?.from ?? null}
          />
        </div>
      )}
    </GameReplay>
  );
}
