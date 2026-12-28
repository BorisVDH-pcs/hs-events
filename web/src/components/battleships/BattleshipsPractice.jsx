import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPractice } from '../../lib/battleshipsPractice.js';
import { REVEAL_DELAY_MS, SHOT_LEAD_MS } from '../../lib/fireEffect.js';
import PracticeFrame, { useCheers, usePractice } from '../practice/PracticeFrame.jsx';
import FireEffect from '../FireEffect.jsx';
import BattleshipsGame from './BattleshipsGame.jsx';

/**
 * A practice game of Battleships: BattleshipsGame on a made-up event
 * (lib/battleshipsPractice.js). See PracticeFrame.
 *
 * Every shot has its cannon, and what it did shows when the cannon is done, as
 * in a real game (App.jsx and hooks/useGame.js do both there).
 *
 *   boardTab   the page's, so that How to Play can bring a board up; its own without one
 */
export default function BattleshipsPractice({
  onLeave = null, teams: switchTeams = false, muted = false, boardTab, onBoardTab,
}) {
  const practice = usePractice(createPractice);
  const { sim, teamId, version, refresh, running } = practice;
  const [ownTab, setOwnTab] = useState('enemy');
  const tab = onBoardTab ? boardTab : ownTab;
  const setTab = onBoardTab ?? setOwnTab;

  const [shot, setShot] = useState(null);
  const [loaded, setLoaded] = useState(null); // my team's tile whose fuse is burning
  const firing = useRef(null); // the wait until the cannon is done
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const stop = sim.subscribe((e, past) => {
      if (e.type !== 'shot_fired' || past) return;
      const mine = e.team_id === teamId;
      setBusy(true);
      setLoaded(mine ? { id: e.id, tile: sim.tilesFor(teamId).find((t) => t.id === e.payload.tile_id), mine: e.payload.by === `${teamId}-0` } : null);
      clearTimeout(firing.current);
      const cannon = () => {
        setShot({ nonce: e.id, result: e.payload.result });
        firing.current = setTimeout(() => { firing.current = null; setBusy(false); refresh(); }, REVEAL_DELAY_MS);
      };
      if (mine) firing.current = setTimeout(cannon, SHOT_LEAD_MS); else cannon();
    });
    return () => { stop(); setLoaded(null); clearTimeout(firing.current); firing.current = null; setShot(null); setBusy(false); };
  }, [sim, refresh, teamId]);

  /** Nothing new shows while the cannon is still going. */
  const later = useCallback(() => { if (!firing.current) refresh(); }, [refresh]);
  const held = useMemo(() => ({ ...practice, refresh: later }), [practice, later]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => ({
    game: sim.game,
    teams: sim.teams,
    tiles: sim.tilesFor(teamId),
    myShipCells: sim.shipCells(teamId),
    myFleet: sim.fleetFor(teamId),
    enemyShots: sim.enemyShots(teamId),
    events: sim.eventsFor(teamId),
    evidence: sim.evidenceFor(teamId),
  }), [sim, teamId, version]);
  const enemy = sim.teams.find((t) => t.id !== teamId).id;
  const cheers = useCheers(practice);
  const last = shown.events.find((e) => e.type === 'shot_fired' && e.team_id === teamId)?.payload.tile_id;
  const placing = shown.game.status === 'placement';

  /** A row of the controls that shows on one of the two boards. */
  const on = (board, run) => () => { setTab(board); run(); };

  return (
    <>
      <FireEffect shot={shot} muted={muted} />
      <PracticeFrame
        practice={held}
        game={shown.game}
        onLeave={onLeave}
        switchTeams={switchTeams}
        onStart={() => setTab('enemy')}
        sheet={placing}
        heading={placing ? 'Before the start' : undefined}
        rows={placing ? [
          { icon: 'place', label: 'Place my fleet for me', run: () => sim.placeForMe(teamId) },
          { icon: 'play', label: 'Start the game', run: () => sim.startGame(), off: !sim.fleetReady(teamId) },
        ] : running || busy ? [
          { icon: 'award', label: 'You sink a ship', run: on('enemy', () => sim.sinks(teamId)), off: busy },
          { icon: 'done', label: 'A teammate finishes a tile', run: on('enemy', () => sim.mateFinishes(teamId)), off: busy },
          { icon: 'activity', label: 'A teammate hands in a screenshot', run: on('enemy', () => sim.mateHandsIn(teamId)), off: busy },
          { icon: 'clan', label: 'Teammates cheer your last tile', run: on('enemy', () => { for (const e of ['🔥', '👏']) sim.cheer(teamId, last, e, sim.mate(teamId)); }), off: busy || !last },
          { icon: 'alert', label: 'The enemy hits you', run: () => sim.hits(enemy), off: busy },
          { icon: 'activity', label: 'The enemy sinks your ship', run: on('fleet', () => sim.sinks(enemy)), off: busy },
          { icon: 'help', label: 'Get a preview for the pet jar', run: () => sim.addPet(teamId), off: busy },
          { icon: 'finish', label: 'Skip to the end', run: () => sim.playToEnd(), off: busy },
        ] : []}
      >
        {({ side, tileTools }) => (
          <BattleshipsGame
            key={`${shown.game.id}:${teamId}`}
            game={shown.game}
            teams={shown.teams}
            myTeamId={teamId}
            myRole="captain"
            tiles={shown.tiles}
            myShipCells={shown.myShipCells}
            myFleet={shown.myFleet}
            enemyShots={shown.enemyShots}
            events={shown.events}
            evidence={shown.evidence}
            onRefresh={later}
            muted={muted}
            boardTab={tab}
            onBoardTab={setTab}
            tileTools={(tile, onFired) => (running || busy
              // Three of them under each other, so the short form.
              ? tileTools(() => onFired(tile, sim.finishTask(teamId, tile.id).result), { off: busy, brief: true, one: sim.needsMore(teamId, sim.tileById.get(tile.id)) ? () => sim.handInOne(teamId, tile.id) : null,
              }) : null)}
            side={side}
            cheers={cheers}
            loaded={loaded}
            onLoadedSeen={() => setLoaded(null)}
          />
        )}
      </PracticeFrame>
    </>
  );
}
