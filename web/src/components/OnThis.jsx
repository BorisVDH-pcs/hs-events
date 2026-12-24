import { useState } from 'react';
import { markText } from '../lib/groupFun.js';

/**
 * "I'm on this", under a tile's heading: who on the team is working on it, and
 * the button that says you are. A note to the team, not a lock -- anybody can
 * still send in a screenshot for the tile.
 */
export default function OnThis({ tileId, marks, onToggle }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const mark = marks.get(tileId);
  const mine = mark?.mine === true;

  async function press() {
    setBusy(true); setError(null);
    try { await onToggle(tileId, !mine); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <div className="on-this">
      <span className={mark ? '' : 'muted'}>
        {mark ? <><span aria-hidden="true">🙋 </span>{markText(mark)}</> : 'Nobody is on this yet'}
      </span>
      <button type="button" className="ghost" aria-pressed={mine} disabled={busy} onClick={press}>
        {mine ? 'I’m off it' : 'I’m on this'}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
