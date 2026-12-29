import { bingoFrames } from '../../lib/gameReplay.js';
import { cardCells } from '../../lib/bingo.js';
import { markerColor } from '../../lib/snakes.js';
import TileIcon from '../TileIcon.jsx';
import GameReplay, { useGameReplay } from '../fun/GameReplay.jsx';

export const useBingoReplay = ({ game, standings, refreshKey }) => useGameReplay({
  game, refreshKey, types: ['tile_completed'],
  build: (events) => bingoFrames({ events, standings, startedAt: game.started_at }),
});

/** How a finished bingo went: every team's card filling up side by side. See GameReplay. */
export default function BingoReplay({ replay, game, teams, tiles, myTeamId, podium, winner }) {
  const at = new Map(tiles.map((t) => [t.position, t]));
  const cells = cardCells(game.grid_size).map((c) => at.get(c.position));
  // Past this the pictures are specks.
  const pictures = game.grid_size <= 6 && teams.length <= 6;
  const has = (f, id) => f?.points[id] ?? 0;
  return (
    <GameReplay
      replay={replay} teams={teams} myTeamId={myTeamId} podium={podium} winner={winner}
      points={has} shown={(f, id) => `${has(f, id)}/${tiles.length}`} top={tiles.length}
      news={(f) => ({ teamId: f.news.at(-1).teamId, text: `finished ${tiles.find((t) => t.id === f.news.at(-1).tileId)?.name ?? 'a tile'}` })}
    >
      {(now) => (
        <div className="replay-cards" style={{ '--size': game.grid_size }}>
          {teams.map((t) => {
            const done = new Set(now?.cards[t.id] ?? []);
            return (
              <div key={t.id} className="replay-card" style={{ '--tint': markerColor(t.slot) }}>
                <h4>{t.name}</h4>
                <div>
                  {cells.map((tile, i) => (
                    <i key={i} className={done.has(tile?.id) ? 'on' : ''}>
                      {pictures && done.has(tile?.id) && <TileIcon slug={tile.icon} fallback={null} />}
                    </i>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </GameReplay>
  );
}
