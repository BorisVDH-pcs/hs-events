import { battleFrames } from '../../lib/gameReplay.js';
import { allCells, coordLabel, fromPosition, toPosition } from '../../lib/board.js';
import GameReplay, { useGameReplay } from '../fun/GameReplay.jsx';

export const useBattleshipsReplay = ({ game, refreshKey }) => useGameReplay({
  game, refreshKey, types: ['shot_fired', 'ship_sunk'],
  build: (events) => battleFrames({ events, startedAt: game.started_at }),
});

const SQUARES = allCells().map(({ row, col }) => toPosition(row, col));

/** How a finished Battleships went: every shot on both fleets. See GameReplay. */
export default function BattleshipsReplay({ replay, game, teams, myTeamId, podium, winner }) {
  const hits = (f, id) => f?.points[id] ?? 0;
  const sunk = (f, id) => f?.sunk[id] ?? 0;
  return (
    <GameReplay
      replay={replay} teams={teams} myTeamId={myTeamId} podium={podium} winner={winner}
      points={hits} shown={(f, id) => `${sunk(f, id)}/${game.fleet.length} ships sunk`}
      top={game.fleet.reduce((a, b) => a + Number(b), 0)}
      news={({ news: s }) => {
        const { row, col } = fromPosition(s.position);
        return { teamId: s.teamId, text: s.sank ? `sank a ship of ${s.sank}!` : `${s.result === 'hit' ? 'hit' : 'missed at'} ${coordLabel(row, col)}` };
      }}
    >
      {(now, over) => (
        <div className="replay-seas">
          {teams.map((t) => {
            // What this fleet took is what the other team fired.
            const by = teams.find((o) => o.id !== t.id)?.id;
            const shots = now?.shots[by] ?? {};
            const fresh = !over && now?.news.teamId === by ? now.news.position : null;
            return (
              <div key={t.id} className="replay-sea">
                <h4>{t.name}</h4>
                <div>{SQUARES.map((p) => <i key={p} className={`${shots[p] ?? ''}${p === fresh ? ' now' : ''}`} />)}</div>
              </div>
            );
          })}
        </div>
      )}
    </GameReplay>
  );
}
