import { useMemo, useState } from 'react';
import { useGameServer } from '../../lib/gameServer.js';
import { useCountdown, pad } from '../../lib/countdown.js';
import { canSubmit, countLabel, resultText, timeIsUp } from '../../lib/bingo.js';
import useSettleAtEnd from '../../hooks/useSettleAtEnd.js';
import EventFeed from '../EventFeed.jsx';
import TeamNameEditor from '../TeamNameEditor.jsx';
import StartTimeBadge from '../StartTimeBadge.jsx';
import BingoCard from './BingoCard.jsx';
import BingoStandings from './BingoStandings.jsx';
import BingoTilePanel from './BingoTilePanel.jsx';
import BingoReplay, { useBingoReplay } from './BingoReplay.jsx';
import TileMoment, { useTileMoment } from '../fun/TileMoments.jsx';
import FloatingCheers from '../fun/Cheers.jsx';
import LootBeams from '../fun/LootBeam.jsx';
import FinalHour, { useFinalHour } from '../fun/FinalHour.jsx';
import { LeadBanner, useLead } from '../fun/Lead.jsx';
import Podium from '../Podium.jsx';
import PhoneSheet from '../PhoneSheet.jsx';
import Awards from '../Awards.jsx';
import useTileMarks from '../../hooks/useTileMarks.js';
import { ordinal } from '../../lib/history.js';
import GameHint from '../GameHint.jsx';
import { usePlayerView } from '../../lib/playerView.js';

/**
 * The player's view of a bingo game.
 *
 * Same three columns as battleships -- feed on the left, board in the middle,
 * the thing you act on at the right -- so a player moving between the two
 * modes does not have to relearn where anything is.
 *
 * THE TIMER. Submissions are refused from `ends_at`, which fixes the result.
 * The database records it within a minute by itself (event_clock); this page
 * asks it to straight away (bingo_settle) when its countdown reaches zero --
 * see useSettleAtEnd.
 *
 * `tileTools` and `side` are a practice game's: its buttons under the tile, and
 * its controls at the bottom of the right column. A real game passes neither.
 * `cheers` is applause for finished tiles (fun/Cheers.jsx), where there is any.
 */
export default function BingoGame({
  game, teams, myTeamId, myRole, tiles, standings, events, evidence, onRefresh, tileTools, side = null, cheers = null,
}) {
  const { settleBingo } = useGameServer();
  const { showBoard } = usePlayerView();
  const [selectedId, setSelectedId] = useState(null);
  const [viewTeamId, setViewTeamId] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  const isPreparation = game.status === 'setup' || game.status === 'placement';
  const isActive = game.status === 'active';
  const isFinished = game.status === 'finished';
  const myTeam = teams.find((t) => t.id === myTeamId) ?? null;
  const mine = standings.find((s) => s.team_id === myTeamId) ?? null;
  const viewing = viewTeamId ? standings.find((s) => s.team_id === viewTeamId) : null;
  const doneIds = useMemo(
    () => (viewing ? new Set(viewing.completed_tile_ids ?? []) : null),
    [viewing],
  );

  // Selection is held as an id, and re-read from `tiles` so the panel follows
  // every refresh rather than freezing at what it was when pressed.
  const selected = tiles.find((t) => t.id === selectedId) ?? null;

  useSettleAtEnd({
    active: isActive, gameId: game.id, endsAt: game.ends_at, now, setNow,
    settle: () => settleBingo(game.id), onRefresh,
  });

  const { marks, toggle } = useTileMarks(game.id, isActive && Boolean(myTeamId), events?.[0]?.id ?? null);
  const lineBonus = game.line_bonus ?? 0;

  // A tile finished: the player's own takes the stage, a teammate's is a slip.
  const look = (id) => { setViewTeamId(null); setSelectedId(id); showBoard(); };
  const [moment, momentDone] = useTileMoment({
    tiles, scope: `${game.id}:${myTeamId}`, live: isActive && Boolean(myTeamId), mine: selectedId,
    dress: ({ tile, more, from, to }) => ({
      big: tile.id === selectedId, worth: `+${more + 1}`, bar: { from, to, of: tiles.length },
      note: `${to} of ${tiles.length} tiles`, onLook: () => look(tile.id),
    }),
  });
  const [lead, leadDone] = useLead({
    standings, myTeamId, scope: `${game.id}:${myTeamId}`, live: isActive, score: (s) => s.tiles_completed,
  });
  const finalHour = useFinalHour(game.ends_at, isActive);
  const replay = useBingoReplay({ game, standings, refreshKey: events?.[0]?.id ?? null });

  const submittable = canSubmit(game, myTeamId, now);
  const closedReason = !myTeamId
    ? 'You are not on a team in this game.'
    : isFinished
      ? 'The game is over.'
      : timeIsUp(game, now)
        ? "Time's up — no more submissions."
        : !isActive
          ? 'Submissions open when the game starts.'
          : null;

  if (isPreparation) {
    return (
      <>
        {myTeamId && <StartTimeBadge startsAt={game.starts_at} mode={game.mode} />}
        {myRole === 'captain' && myTeam && (
          <section className="card">
            <h2>Your team</h2>
            <TeamNameEditor team={myTeam} onRenamed={() => onRefresh?.()} />
          </section>
        )}
        <section className="card">
          <h2>{game.name}</h2>
          <p className="muted">
            A {game.grid_size}×{game.grid_size} card. Every tile opens when the game starts.
          </p>
        </section>
        <EventFeed events={events} teams={teams} myTeamId={myTeamId} />
      </>
    );
  }

  const result = resultText(game, teams);
  // Only while the standings agree with who the server says won: evidence taken
  // back after the end can re-rank the teams without moving the win.
  const podium = isFinished && game.winner_team_id && standings[0]?.team_id === game.winner_team_id
    ? standings.slice(0, 3).filter((s) => s.tiles_completed > 0).map((s) => ({
        s: { place: s.place, name: s.team_name },
        mine: s.team_id === myTeamId,
        shown: countLabel(s, lineBonus),
      }))
    : [];

  return (
    <>
      {moment && <TileMoment key={moment.id} moment={moment} cheers={cheers} onDone={momentDone} />}
      {lead && !moment?.big && <LeadBanner name={lead} onDone={leadDone} />}
      <LootBeams tiles={tiles} scope={`${game.id}:${myTeamId}`} live={isActive && !viewTeamId} />
      <FloatingCheers cheers={cheers} />
      <FinalHour on={finalHour} endsAt={game.ends_at} />
      {replay.frames.length > 0 && (
        <BingoReplay key={game.id} replay={replay} game={game} teams={teams} tiles={tiles} myTeamId={myTeamId} podium={podium} winner={teams.find((t) => t.id === game.winner_team_id)} />
      )}
      {result && !replay.holding && (podium.length > 0 && !replay.frames.length ? (
        <section className="card bingo-result">
          <h2>{result}</h2>
          <Podium rows={podium} empty="–" />
        </section>
      ) : <p className="banner">{result}</p>)}
      {isFinished && !replay.holding && (
        <Awards game={game} refreshKey={events?.[0]?.id} winner={teams.find((t) => t.id === game.winner_team_id)?.name} podium={podium} />
      )}

      <section className={`boards${finalHour ? ' final-hour' : ''}`}>
        <div className="board-layout">
          <div className={`feed-col${replay.holding ? ' held' : ''}`}>
            <div id="bingo-standings-section">
              <BingoStandings
                standings={standings}
                lineBonus={lineBonus}
                myTeamId={myTeamId}
                viewingTeamId={viewTeamId}
                onView={(id) => { setViewTeamId(id); setSelectedId(null); showBoard(); }}
              />
            </div>
            <EventFeed events={events} teams={teams} myTeamId={myTeamId} />
          </div>

          <div className="board-col" id="bingo-card-section">
            <div className="tabs board-tabs bingo-tabs">
              <button
                className={viewTeamId ? '' : 'on'}
                onClick={() => { setViewTeamId(null); setSelectedId(null); }}
              >
                Your card{mine ? ` · ${countLabel(mine, lineBonus)}` : ''}
                {mine?.tiles_completed > 0 && <span className="narrow-only"> · {ordinal(mine.place)}</span>}
              </button>
              {viewing && (
                <button className="on" aria-current="true">
                  {viewing.team_name} · {countLabel(viewing, lineBonus)}
                </button>
              )}
              {isActive && <BingoTimer endsAt={game.ends_at} />}
            </div>

            <BingoCard
              size={game.grid_size}
              tiles={tiles}
              doneIds={doneIds}
              whose={viewTeamId ?? myTeamId}
              selectedId={selectedId}
              marks={viewTeamId ? null : marks}
              onSelect={(tile) => setSelectedId((id) => (id === tile.id ? null : tile.id))}
            />
          </div>

          <div className="side-col" id="bingo-tile-section">
            <PhoneSheet open={Boolean(selected)} label="Tile" onClose={() => setSelectedId(null)}>
              {selected ? (
                <>
                  <BingoTilePanel
                    tile={selected}
                    gameId={game.id}
                    teamId={myTeamId}
                    submittable={submittable}
                    closedReason={closedReason}
                    readOnly={Boolean(viewTeamId)}
                    evidence={evidence}
                    onRefresh={onRefresh}
                    cheers={cheers}
                    marks={marks}
                    onMark={toggle}
                    onClose={() => setSelectedId(null)}
                  />
                  {!viewTeamId && tileTools?.(selected)}
                </>
              ) : (
                <GameHint
                  title={isFinished ? 'Final card' : 'Pick any tile'}
                  text={isFinished
                    ? 'Press a tile to see what was submitted for it.'
                    : `Press one to read its task and hand in screenshots. Each tile is a point${
                      lineBonus > 0 ? `, and every full row or column ${lineBonus} extra` : ''}.`}
                />
              )}
            </PhoneSheet>
            {side}
          </div>
        </div>
      </section>
    </>
  );
}

/** "Ends in 1d 04:12:09", or nothing when the game has no timer. */
function BingoTimer({ endsAt }) {
  const left = useCountdown(endsAt);
  if (!left.set) return null;
  return (
    <span className="next-move-tab bingo-timer" role="timer">
      {left.started
        ? "Time's up"
        : `Ends in ${left.days > 0 ? `${left.days}d ` : ''}${pad(left.hours)}:${pad(left.minutes)}:${pad(left.seconds)}`}
    </span>
  );
}
