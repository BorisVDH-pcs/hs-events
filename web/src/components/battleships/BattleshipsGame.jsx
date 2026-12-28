import { useEffect, useRef, useState } from 'react';
import { useGameServer } from '../../lib/gameServer.js';
import { coordLabel, fromPosition } from '../../lib/board.js';
import { tileProgressText } from '../../lib/tileProgress.js';
import { REVEAL_DELAY_MS, SHOT_RESULT_DURATION_MS } from '../../lib/fireEffect.js';
import ActiveTiles from '../ActiveTiles.jsx';
import Awards from '../Awards.jsx';
import BoardLegend from '../BoardLegend.jsx';
import CaptainPlacement from '../CaptainPlacement.jsx';
import EnemyGrid from '../EnemyGrid.jsx';
import EventFeed from '../EventFeed.jsx';
import EvidencePanel from '../EvidencePanel.jsx';
import MyFleet from '../MyFleet.jsx';
import NextMove from '../NextMove.jsx';
import PetJar from '../PetJar.jsx';
import StartTimeBadge from '../StartTimeBadge.jsx';
import StatsPanel from '../StatsPanel.jsx';
import TeamNameEditor from '../TeamNameEditor.jsx';
import { usePlayerView } from '../../lib/playerView.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Sinkings from '../fun/Sinkings.jsx';
import FloatingCheers, { CheerButtons } from '../fun/Cheers.jsx';
import LootBeams from '../fun/LootBeam.jsx';
import UnderAttack, { useAttack } from '../fun/UnderAttack.jsx';
import { myWrecks } from '../../lib/sinkings.js';
import TileMoment from '../fun/TileMoments.jsx';
import BattleshipsReplay, { useBattleshipsReplay } from './BattleshipsReplay.jsx';
import { SHOT_LEAD_MS } from '../../lib/fireEffect.js';

/**
 * The player's view of a Battleships game: the fleet to place while it is being
 * prepared, then two boards, the tiles locked in and the pet jar.
 *
 *   moments     whether a ship going down is shown, which it is not to somebody
 *               looking in on a team
 *   theirs      it is another team's screen, looked at from Game history
 *   boardTab    'enemy' or 'fleet', kept by the page so that How to Play can
 *               bring the right one up
 *   tileTools   (tile, onFired) and `side` are a practice game's: its buttons on
 *               a locked-in tile, and its controls at the top of the right column. A real
 *               game passes neither.
 *
 *   cheers      applause for finished tiles (fun/Cheers.jsx), where there is any
 *   loaded      { id, tile, mine } the tile that is about to fire, told before
 *               the cannon goes off (SHOT_LEAD_MS), and `onLoadedSeen` puts it away
 *
 * The cannon itself is the page's (FireEffect), because an organiser with no
 * team hears it too.
 */
export default function BattleshipsGame({
  game, teams, myTeamId, myRole, tiles, myShipCells, myFleet, enemyShots, events, evidence, onRefresh,
  muted = false, moments = true, theirs = false, boardTab, onBoardTab, tileTools, side = null,
  loaded = null, onLoadedSeen, cheers = null,
}) {
  const { claimTile, spendPetJar } = useGameServer();
  const { showBoard } = usePlayerView();
  const [notice, setNotice] = useState(null);
  const [shotResult, setShotResult] = useState(null);
  const [busyTileId, setBusyTileId] = useState(null);
  // A locked-in square the team has pressed to re-read its evidence. Held as an
  // id rather than the row, so it survives a refresh of the tile list.
  const [openTileId, setOpenTileId] = useState(null);
  // Spending a pet-jar preview: the board becomes the picker, so the mode and
  // its result live here rather than inside the card that starts it.
  const [petPick, setPetPick] = useState(false);
  const [petPreview, setPetPreview] = useState(null);
  const [confirm, confirmDialog] = useConfirm();
  const resultRevealTimerRef = useRef(null);
  const resultHideTimerRef = useRef(null);

  useEffect(() => () => {
    clearTimeout(resultRevealTimerRef.current);
    clearTimeout(resultHideTimerRef.current);
  }, []);

  // Matches the column's own default, set to 3 by migration 0031.
  const maxActive = game.max_active_tiles ?? 3;
  // A parked tile is active but holds no slot: an organiser revoked the
  // submission that finished it, so the claim and its evidence survive and the
  // team has to lock it in again. Counting it here would say a team of three
  // was full when the database would happily give them a fourth.
  const activeCount = tiles.filter((t) => t.claim_status === 'active' && !t.paused).length;
  const isActive = game.status === 'active';
  // The database enum still calls this phase `placement`; the players call it
  // preparation. Renaming the value itself would break every guard that
  // compares against the string, so the rename is in the words, not the schema.
  const isPreparation = game.status === 'placement';
  const isFinished = game.status === 'finished';
  const canClaim = isActive && Boolean(myTeamId) && activeCount < maxActive;
  // The short form of NextMove's title, for the tab-row label. Kept in sync
  // with components/NextMove.jsx by hand.
  const nextMoveTitle = activeCount >= maxActive
    ? 'Finish an active tile'
    : activeCount > 0
      ? 'Continue an active tile, or claim another'
      : 'Claim a square in enemy waters';
  const myTeam = teams.find((t) => t.id === myTeamId) ?? null;
  // Derived rather than trusted: the last charge can be spent in another tab,
  // or the game can finish, while the mode is armed. Reading it from the count
  // means the board cannot be left offering a preview there is nothing to pay
  // for, without a second effect to switch it off.
  const petPicking = petPick && !isFinished && (myTeam?.pet_jar_count ?? 0) > 0;
  // Re-read from `tiles` so the panel's counts follow a refresh rather than
  // freezing at whatever they were when the square was pressed.
  const openTile = tiles.find((t) => t.id === openTileId && t.revealed) ?? null;

  async function onClaim(tile) {
    // A grid cell is a small target, especially on a phone, and locking a tile
    // in is not free: it takes one of the team's active slots until the tile is
    // fired. Firing already confirms in ActiveTiles; locking in should too.
    const { row, col } = fromPosition(tile.position);
    if (!(await confirm(
      `Lock in ${coordLabel(row, col)}? It takes one of your active slots.`,
      { title: `Lock in ${coordLabel(row, col)}`, confirmLabel: 'Lock it in' }
    ))) return;

    setBusyTileId(tile.id);
    setNotice(null);
    try {
      await claimTile(tile.id);
      await onRefresh?.();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusyTileId(null);
    }
  }

  /**
   * Spend one pet-jar preview on the square just pressed.
   *
   * Asked for first, because a preview is earned one screenshot at a time and
   * the board is a hundred small targets — a mis-press used to spend a charge
   * on a square nobody chose, with nothing to undo it. The coordinate is in
   * the question so the answer is against the square the player meant.
   */
  async function onPetPick(tile) {
    const { row, col } = fromPosition(tile.position);
    const label = coordLabel(row, col);
    if (!(await confirm(
      `Spend a preview on ${label}? It shows the task, not whether a ship is there.`,
      { title: `Preview ${label}`, confirmLabel: 'Spend it' }
    ))) return;

    setBusyTileId(tile.id);
    setNotice(null);
    try {
      const result = await spendPetJar(tile.id);
      setPetPreview({ ...result, coord: label });
      setPetPick(false);
      await onRefresh?.();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusyTileId(null);
    }
  }

  /** A tile of ours was fired. */
  function onFired(tile, result) {
    // Sound/animation come from the realtime subscription
    // above, not from here — but this client already knows
    // the result, so an un-delayed refresh would color the
    // tile and show its result before its own gif/sound had
    // even started. Wait out the same beat everyone else's
    // realtime-triggered reveal does.
    clearTimeout(resultRevealTimerRef.current);
    clearTimeout(resultHideTimerRef.current);
    setShotResult(null);
    resultRevealTimerRef.current = setTimeout(() => {
      // A shot can be submitted while "Your fleet" is open.
      // Bring its destination into view so the local result
      // is never hidden on the other board tab.
      onBoardTab('enemy');
      setShotResult({ tileId: tile.id, result, nonce: Date.now() });
      onRefresh?.();
      resultHideTimerRef.current = setTimeout(
        () => setShotResult(null),
        SHOT_RESULT_DURATION_MS
      );
    }, (onLoadedSeen ? SHOT_LEAD_MS : 0) + REVEAL_DELAY_MS);
  }

  const scope = `${game.id}:${myTeamId}`;
  const hit = useAttack({
    enemyShots, tiles, scope, live: isActive && Boolean(myTeamId) && moments,
    sunk: myWrecks(myShipCells, enemyShots, tiles).length,
  });

  // The last ship goes down first, then the whole game plays back.
  const [sinking, setSinking] = useState(false);
  const replay = useBattleshipsReplay({ game, refreshKey: events?.[0]?.id ?? null });
  const holding = replay.holding || (isFinished && sinking);
  const winner = teams.find((t) => t.id === game.winner_team_id);
  const podium = isFinished && winner
    ? [winner, ...teams.filter((t) => t.id !== winner.id)].map((t, i) => {
      const sunk = replay.frames.at(-1)?.sunk[t.id] ?? 0;
      return { s: { place: i + 1, name: t.name }, shown: `${sunk} sunk`, mine: t.id === myTeamId };
    }) : [];
  const shell = loaded?.tile;
  const target = shell && coordLabel(fromPosition(shell.position).row, fromPosition(shell.position).col);

  return (
    <>
      {shell && (
        <TileMoment
          key={loaded.id} cheers={cheers} onDone={() => onLoadedSeen?.()}
          moment={{
            big: loaded.mine, tile: { ...shell, name: shell.name ?? 'A tile' }, worth: target, fuse: SHOT_LEAD_MS, ms: loaded.mine ? SHOT_LEAD_MS : undefined,
            note: `Firing at ${target}`, onLook: () => { onBoardTab('enemy'); showBoard(); },
          }}
        />
      )}
      {hit && (
        <UnderAttack key={hit.id} hit={hit} onFleet={boardTab === 'fleet'} onLook={() => { onBoardTab('fleet'); showBoard(); }} />
      )}
      <LootBeams tiles={tiles} scope={scope} live={isActive} />
      <FloatingCheers cheers={cheers} />
      {notice && <p className="error">{notice}</p>}

      {isFinished && !holding && <p className="banner">{winner?.name} wins.</p>}
      {replay.frames.length > 0 && !sinking && (
        <BattleshipsReplay key={game.id} replay={replay} game={game} teams={teams} myTeamId={myTeamId} podium={podium} winner={winner} />
      )}
      {isFinished && !holding && (
        <Awards
          game={game} refreshKey={events?.[0]?.id} winner={winner?.name} podium={podium}
        />
      )}

      {/* Placement can happen well ahead of the scheduled time, but the
          time itself is still worth a captain keeping an eye on while
          arranging ships — it says nothing changes if it runs out. */}
      {isPreparation && myTeamId && (
        <StartTimeBadge startsAt={game.starts_at} mode={game.mode} />
      )}

      {/* Prep only, and first: naming the team is the opening move, and
          once the game starts the name is settled. An admin can still
          rename either team from the console if one has to be fixed
          mid-event — rename_team itself has no phase guard. */}
      {isPreparation && myRole === 'captain' && myTeam && (
        <section className="card">
          <h2>Your team</h2>
          <TeamNameEditor team={myTeam} onRenamed={() => onRefresh?.()} />
        </section>
      )}

      {isPreparation && myTeamId && (
        <CaptainPlacement
          isCaptain={myRole === 'captain'}
          teamId={myTeamId}
          teamName={myTeam?.name ?? 'your'}
          fleet={game.fleet}
          shipsPlaced={myFleet.length}
          onPlaced={() => onRefresh?.()}
        />
      )}

      {/* No board layout to sit beside yet, so full width same as always.
          Once the boards appear the feed moves into the left column. */}
      {isPreparation && <EventFeed events={events} teams={teams} myTeamId={myTeamId} />}

      {/* Nothing here means anything until the game starts: there is no
          enemy to shoot at, your own fleet is the thing you are still
          arranging above, and no tile can be locked in yet. Showing all
          three during preparation left the placement board sharing the
          screen with two boards that could only say "not yet", and pushed
          the one thing a captain has to do off the top. */}
      {!isPreparation && (
      <>
      {/* PROTOTYPE: the live prompt (claim / continue / finish) moved into
          the tab row below as a one-line label — see .next-move-tab. The
          full card stays only for "finished", which the tab-row label
          doesn't cover and which already reads as an event, not an
          ongoing prompt. */}
      {isFinished && (
        <NextMove
          activeCount={activeCount}
          maxActive={maxActive}
          canClaim={canClaim}
          isFinished={isFinished}
        />
      )}
      <section className="boards">
        <div className="board-layout">
          {/* Stats sit above the activity feed in the same left-hand
              column: read-only context first, then the scrolling log
              underneath it, height-capped so a long game doesn't grow
              the page underneath it. */}
          <div className={`feed-col${holding ? ' held' : ''}`}>
            <StatsPanel gameId={game.id} teams={teams} myTeamId={myTeamId} />
            <EventFeed events={events} teams={teams} myTeamId={myTeamId} />
          </div>

          <div className={`board-col${hit ? ' attacked' : ''}`}>
            {/* The same tab strip the admin console uses, so this reads as
                part of the app rather than a second idea about tabs. */}
            <div className="tabs board-tabs" id="board-tabs-row">
              <button
                className={boardTab === 'enemy' ? 'on' : ''}
                onClick={() => onBoardTab('enemy')}
              >
                {/* Somebody looking in on another team's game: it is not
                    their fleet, and the banner says whose it is. */}
                {theirs ? 'Their shots' : 'Enemy waters'}
              </button>
              <button
                className={boardTab === 'fleet' ? 'on' : ''}
                onClick={() => onBoardTab('fleet')}
              >
                {theirs ? 'Their fleet' : 'Your fleet'}
              </button>
              {!isFinished && (
                <span className="next-move-tab">{nextMoveTitle}</span>
              )}
            </div>

            <Sinkings
              scope={`${game.id}:${myTeamId}`}
              live={isActive && Boolean(myTeamId) && moments}
              tiles={tiles}
              myShipCells={myShipCells}
              enemyShots={enemyShots}
              fleet={game.fleet}
              teams={teams}
              myTeamId={myTeamId}
              muted={muted}
              onSide={onBoardTab}
              onBusy={setSinking}
            >
            {(wreck) => (boardTab === 'enemy' ? (
              <div id="enemy-board-section">
                <EnemyGrid
                  tiles={tiles}
                  onClaim={onClaim}
                  onInspect={(tile) =>
                    setOpenTileId((id) => (id === tile.id ? null : tile.id))}
                  openTileId={openTileId}
                  canClaim={canClaim}
                  busyTileId={busyTileId}
                  shotResult={shotResult}
                  petPick={petPicking}
                  onPetPick={onPetPick}
                  wreck={wreck?.side === 'enemy' ? wreck : null}
                />
                <BoardLegend view="enemy" />
                {openTile?.claim_status === 'fired' && <CheerButtons cheers={cheers} tileId={openTile.id} />}
                {openTile && (
                  <EvidencePanel
                    title={openTile.name}
                    coord={coordLabel(
                      fromPosition(openTile.position).row,
                      fromPosition(openTile.position).col
                    )}
                    meta={
                      // No claim: only a finished game opens such a tile
                      // (20261207200000) -- one this team never went for.
                      !openTile.claim_id
                        ? (openTile.previewed
                          ? 'Previewed from the pet jar, never locked in'
                          : 'Never locked in')
                        : tileProgressText(openTile) +
                          (openTile.claim_status === 'fired'
                            ? ` · fired, ${openTile.claim_result}` +
                              (openTile.ship_sunk ? ' — ship sunk!' : '')
                            : openTile.paused
                              ? ' · unlocked by an organiser — lock it in again'
                              : ' · not yet fired')
                    }
                    empty={!openTile.claim_id ? null : undefined}
                    items={evidence.filter((e) => e.claim_id === openTile.claim_id)}
                    onClose={() => setOpenTileId(null)}
                  />
                )}
              </div>
            ) : (
              <div id="fleet-board-section">
                <MyFleet
                  myShipCells={myShipCells}
                  enemyShots={enemyShots}
                  tiles={tiles}
                  wreck={wreck?.side === 'fleet' ? wreck : null}
                  struck={hit?.position}
                />
                <BoardLegend view="fleet" />
              </div>
            ))}
            </Sinkings>
          </div>

          {/* The two slots are what a player checks and acts on most
              often mid-game, so they sit at the very top of the column
              beside the board rather than under the score. */}
          <div className="side-col">
            {/* Above the slots: three of them make the column a long one. */}
            {side}
            {/* Hidden once the game is finished. The slots carry working
                upload controls, and a submit that completes a tile fires
                the shot — so leaving them on screen after a result
                invited a team to finish a tile it was still working on
                and fire into a match that was already decided. 0027
                refuses that server-side; this stops the page offering it
                in the first place. */}
            {!isFinished && (
              <ActiveTiles
                tiles={tiles}
                maxActive={maxActive}
                gameId={game.id}
                teamId={myTeamId}
                onRefresh={() => onRefresh?.()}
                tileTools={(tile) => tileTools?.(tile, onFired)}
                onFired={onFired}
              />
            )}

            {!isFinished && myTeamId && (
              <PetJar
                gameId={game.id}
                teamId={myTeamId}
                count={myTeam?.pet_jar_count ?? 0}
                tiles={tiles}
                onRefresh={() => onRefresh?.()}
                pickMode={petPicking}
                // Turning the mode on brings the board it applies to into
                // view: the button is in the side column, which is on
                // screen next to either board tab.
                onPickMode={(on) => { setPetPick(on); if (on) onBoardTab('enemy'); }}
                preview={petPreview}
                onDismissPreview={() => setPetPreview(null)}
              />
            )}
          </div>
        </div>
      </section>
      </>
      )}
      {confirmDialog}
    </>
  );
}
