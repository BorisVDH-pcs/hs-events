import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSpot } from './spot.jsx';
import './extras.css';

export const CHEERS = ['🔥', '👏'];
const FLOAT_MS = 2600;

/**
 * Two taps' worth of applause for a finished tile, and how often it was given.
 *
 *   cheers  { list: [{ id, tileId, emoji, name, mine }], send(tileId, emoji) }
 */
export function CheerButtons({ cheers, tileId, quiet = false }) {
  if (!cheers) return null;
  return (
    <div className={`cheer-row${quiet ? ' quiet' : ''}`} data-cheer={tileId} role="group" aria-label="Cheer for this tile">
      {CHEERS.map((emoji) => {
        const given = cheers.list.filter((c) => c.tileId === tileId && c.emoji === emoji);
        return (
          <button
            key={emoji} type="button" className={`cheer${given.some((c) => c.mine) ? ' on' : ''}`}
            title={given.map((c) => c.name).join(', ') || undefined}
            onClick={() => cheers.send(tileId, emoji)}
          >
            {emoji}{given.length > 0 && <b>{given.length}</b>}
          </button>
        );
      })}
    </div>
  );
}

/** The cheers given just now, by anyone on the team, floating up from their tile. */
export default function FloatingCheers({ cheers }) {
  const seen = useRef(null);
  const [now, setNow] = useState([]);
  const list = cheers?.list;
  useEffect(() => {
    if (!list) return;
    const known = seen.current;
    seen.current = new Set(list.map((c) => c.id));
    if (!known) return;
    const fresh = list.filter((c) => !known.has(c.id));
    if (!fresh.length) return;
    setNow((n) => [...n, ...fresh]);
    setTimeout(() => setNow((n) => n.filter((c) => !fresh.includes(c))), FLOAT_MS);
  }, [list]);
  return now.length > 0 && createPortal(now.map((c) => <Float key={c.id} cheer={c} />), document.body);
}

function Float({ cheer }) {
  const box = useSpot(cheer.tileId, `[data-cheer="${CSS.escape(cheer.tileId)}"]`);
  return (
    <div ref={box} className="cheer-float" aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} style={{ '--dx': `${((i * 53) % 90) - 45}px`, '--t': `${i * 0.13}s`, '--s': 0.8 + ((i * 7) % 5) * 0.16 }}>{cheer.emoji}</span>
      ))}
      <em>{cheer.name}</em>
    </div>
  );
}
