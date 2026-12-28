import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { coordLabel, fromPosition } from '../../lib/board.js';
import './extras.css';

const HIT_MS = 1500;
const SLIP_MS = 5000;

/**
 * The enemy hit one of my ships: { id, position } | null, for as long as it is
 * told. `sunk` is how many of my ships are down: the shot that sinks one has the
 * ship going down instead (Sinkings).
 */
export function useAttack({ enemyShots, tiles, sunk, scope, live }) {
  const mark = useRef(null);
  const [hit, setHit] = useState(null);
  useEffect(() => {
    const was = mark.current;
    const hits = enemyShots.filter((s) => s.result === 'hit').map((s) => s.tile_id);
    mark.current = { scope, live, hits, sunk };
    if (!was || was.scope !== scope || !live) { setHit(null); return; }
    const fresh = hits.filter((id) => !was.hits.includes(id));
    if (!fresh.length || sunk > was.sunk) return;
    const position = tiles.find((t) => t.id === fresh.at(-1))?.position;
    if (position) setHit({ id: `${position}-${Date.now()}`, position });
  }, [enemyShots, tiles, sunk, scope, live]);
  useEffect(() => {
    if (!hit) return undefined;
    const id = setTimeout(() => setHit(null), SLIP_MS);
    return () => clearTimeout(id);
  }, [hit]);
  return hit;
}

/** The edges of the screen go red; and when the fleet is not on screen, a slip that says where. */
export default function UnderAttack({ hit, onFleet, onLook }) {
  const { row, col } = fromPosition(hit.position);
  return createPortal(
    <>
      <div className="attack-edge" style={{ '--ms': `${HIT_MS}ms` }} aria-hidden="true" />
      {!onFleet && (
        <div className="moment tile slip attack" role="status">
          <div className="moment-card">
            <div className="moment-medal" aria-hidden="true"><span className="moment-art"><b>✸</b></span></div>
            <p className="moment-kicker">Under attack!</p>
            <h3>Your ship at {coordLabel(row, col)} was hit</h3>
            <button type="button" className="moment-look" onClick={onLook}>Look</button>
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}
