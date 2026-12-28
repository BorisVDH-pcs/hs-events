import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tileProgress } from '../../lib/tileProgress.js';
import { useSpot } from './spot.jsx';
import './extras.css';

const BEAM_MS = 2600;
const worked = (tiles) => new Map((tiles ?? []).filter((t) => t.claim_id)
  .map((t) => [t.id, { count: t.evidence_count ?? 0, have: tileProgress(t).have }]));

/**
 * A screenshot handed in, by anyone on the team: a loot beam comes down on its
 * tile and the count goes up. One that finishes the tile has its own card
 * (TileMoments), so it gets no beam.
 */
export default function LootBeams({ tiles, scope, live }) {
  const mark = useRef(null);
  const [beam, setBeam] = useState(null);
  useEffect(() => {
    const was = mark.current;
    mark.current = { scope, live, at: worked(tiles) };
    if (!was || was.scope !== scope || !live) { setBeam(null); return undefined; }
    const tile = tiles.findLast((t) => t.claim_status === 'active' && (t.evidence_count ?? 0) > (was.at.get(t.id)?.count ?? 0));
    if (!tile) return undefined;
    const { have, need } = tileProgress(tile);
    setBeam({ id: `${tile.id}-${Date.now()}`, tileId: tile.id, from: was.at.get(tile.id)?.have ?? 0, to: have, need });
    return undefined;
  }, [tiles, scope, live]);
  useEffect(() => {
    if (!beam) return undefined;
    const id = setTimeout(() => setBeam(null), BEAM_MS);
    return () => clearTimeout(id);
  }, [beam]);
  return beam && createPortal(<Beam key={beam.id} beam={beam} />, document.body);
}

function Beam({ beam }) {
  const box = useSpot(beam.tileId);
  return (
    <div ref={box} className="loot-beam" aria-hidden="true">
      <span className="shaft" /><span className="core" />
      <span className="pool" /><span className="pool two" />
      {Array.from({ length: 12 }, (_, i) => (
        <i key={i} style={{ '--i': i, '--dx': `${((i * 37) % 100) - 50}%`, '--t': `${(i % 6) * 0.17}s` }} />
      ))}
      {beam.need > 0 && (
        <span className="loot-count">
          <span className="roll"><b>{beam.from}</b><b>{beam.to}</b></span>
          <span>/ {beam.need}</span>
        </span>
      )}
    </div>
  );
}
