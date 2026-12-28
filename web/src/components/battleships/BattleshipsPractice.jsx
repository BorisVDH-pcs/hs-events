import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPractice } from '../../lib/battleshipsPractice.js';
import { REVEAL_DELAY_MS } from '../../lib/fireEffect.js';
import PracticeFrame, { usePractice } from '../practice/PracticeFrame.jsx';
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
  const firing = useRef(null); // the wait until the cannon is done
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const stop = sim.subscribe((e, past) => {
      if (e.type !== 'shot_fired' || past) return;
      setShot({ nonce: e.id, result: e.payload.result });
      setBusy(true);
      clearTimeout(firing.current);
      firing.current = setTimeout(() => { firing.current = null; setBusy(false); refresh(); }, REVEAL_DELAY_MS);
    });
    return () => { stop(); clearTimeout(firing.current); firing.current = null; setShot(null); setBusy(false); };
  }, [sim, refresh]);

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
          { icon: 'alert', label: 'The enemy fires at you', run: on('fleet', () => sim.fires(enemy)), off: busy },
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
              ? tileTools(() => onFired(tile, sim.finishTask(teamId, tile.id).result), { off: busy, brief: true }) : null)}
            side={side}
          />
        )}
      </PracticeFrame>
    </>
  );
}
