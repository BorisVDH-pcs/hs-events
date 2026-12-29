import { useEffect, useRef, useState } from 'react';
import { tileState } from '../../lib/bingo.js';
import { pts, tileInitial } from '../../lib/regions.js';
import { tileProgressText } from '../../lib/tileProgress.js';
import TileIcon from '../TileIcon.jsx';
import TileInfo from '../TileInfo.jsx';
import EvidenceUploader from '../EvidenceUploader.jsx';
import EvidencePanel from '../EvidencePanel.jsx';
import XpCounter from './XpCounter.jsx';
import { lootTarget, lootTiles, myAccountNote } from '../../lib/xpTiles.js';
import { useNarrow } from '../PhoneSheet.jsx';

/**
 * One task in an opened region: what it asks for, what it scores, how far the
 * team is, and the uploader. BingoTilePanel's job, with points and a way back
 * to the region instead of a grid coordinate.
 *
 * No lock-in, as in bingo: the first submit opens the tile (regions_open_tile,
 * via `onOpen`) and uploads in the same press. A paste lands here whenever the
 * uploader shows -- the screenshot is already on the clipboard.
 *
 * GP tiles that share one total (`regionTiles` has them all) are one place to
 * hand in: whichever is open on screen, a drop goes on the same total.
 */
export default function RegionTilePanel({
  tile, regionName, gameId, teamId, submittable, closedReason, evidence, onOpen, onRefresh, onBack,
  me, reading, onUpdateTeam, regionTiles = [],
}) {
  const uploaderRef = useRef(null);
  const narrow = useNarrow();
  // A task that counts itself needs no screenshots. Only a player whose own XP
  // cannot be read is offered the uploader, and has to ask for it.
  const [byHand, setByHand] = useState(false);
  const state = tileState(tile);
  const loot = tile.counter?.metric === 'gp';
  const target = loot ? lootTarget(regionTiles) : tile;
  const claims = new Set((loot ? lootTiles(regionTiles) : [tile]).map((t) => t.claim_id).filter(Boolean));
  const mine = evidence.filter((e) => claims.has(e.claim_id));
  const showUploader = submittable && (loot ? Boolean(target) : state !== 'done');

  useEffect(() => {
    if (!showUploader) return undefined;
    function onPaste(e) {
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length || !uploaderRef.current) return;
      e.preventDefault();
      uploaderRef.current.stageFiles(files);
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [showUploader]);

  return (
    <section className="bingo-tile-panel regions-tile-panel" aria-labelledby="regions-tile-title">
      <button type="button" className="ghost regions-back" onClick={onBack}>‹ {regionName}</button>
      <div className="bingo-tile-head">
        <div className="slot-art">
          <TileIcon slug={tile.icon} fallback={<span className="slot-art-coord">{tileInitial(tile.name)}</span>} />
        </div>
        <div>
          <h2 id="regions-tile-title">
            {tile.name}
            <TileInfo tile={tile} />
          </h2>
          <p className="muted">
            <span className="regions-worth">{pts(tile.worth)}</span>
            {' · '}
            {state === 'done' ? 'Completed ✓' : loot ? 'One total for all GP tiles here' : tile.counter ? 'Counts by itself' : tileProgressText(tile)}
          </p>
        </div>
      </div>

      {state === 'done' && (
        <p className="bingo-done-note">
          Your team completed this tile
          {tile.claimed_by_name ? <> — opened by <strong>{tile.claimed_by_name}</strong></> : null}.
        </p>
      )}

      {tile.counter && <XpCounter counter={tile.counter} done={state === 'done'} me={me} reading={reading} onUpdateTeam={state === 'done' ? null : onUpdateTeam} />}

      {showUploader && tile.counter && !loot && !byHand && myAccountNote(me) && (
        <button type="button" className="link" onClick={() => setByHand(true)}>Hand in screenshots instead</button>
      )}

      {showUploader && (!tile.counter || loot || byHand) && (
        <EvidenceUploader
          ref={uploaderRef}
          mode="bingo"
          prominent={narrow}
          claimId={target.claim_id}
          ensureClaimId={() => onOpen(target.id)}
          gameId={gameId}
          teamId={teamId}
          tile={target}
          counted={loot}
          onUploaded={() => onRefresh?.()}
        />
      )}

      {!submittable && state !== 'done' && closedReason && <p className="muted">{closedReason}</p>}

      {mine.length > 0 && (
        <EvidencePanel
          title={loot ? 'GP tiles' : tile.name}
          meta={`Your team's submissions (${mine.length})`}
          items={mine}
          onClose={onBack}
        />
      )}
    </section>
  );
}
