import { useState } from 'react';
import { amountText, counterLabel, counterShare, counterText, myAccountNote } from '../../lib/xpTiles.js';

/**
 * How far the team is on a task that counts itself, who gained it, and the
 * button that has my own XP read now. `me` are my accounts, from regions_xp.
 */
export default function XpCounter({ counter, me, onUpdateMe }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const mine = myAccountNote(me);

  async function press() {
    setBusy(true); setNote(null);
    try {
      if (!(await onUpdateMe())) setNote('Your XP was read less than 5 minutes ago. Try again in a moment.');
    } catch (err) { setNote(err.message); } finally { setBusy(false); }
  }

  return (
    <div className="xp-counter">
      <p className="xp-counter-now">
        <strong>{counterText(counter)}</strong> <span className="muted">{counterLabel(counter.metric)}, whole team</span>
      </p>
      <div className="regions-bar xp-counter-bar" role="progressbar" aria-label="Team progress"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(counterShare(counter) * 100)}>
        <div className="regions-bar-fill" style={{ width: `${counterShare(counter) * 100}%` }} />
      </div>
      <p className="muted">
        Counts by itself from the moment this region opened. The hiscores only see your XP after you log out.
      </p>
      {counter.waiting > 0 && (
        <p className="muted" role="status">
          Still reading the starting XP of {counter.waiting} account{counter.waiting === 1 ? '' : 's'}.
        </p>
      )}
      {onUpdateMe && (
        <div className="xp-counter-me">
          {mine && <span className={mine.tone === 'warn' ? 'xp-counter-warn' : 'muted'} role="status">{mine.text}</span>}
          {me?.length > 0 && (
            <button type="button" className="ghost" disabled={busy || mine?.tone === 'busy'} onClick={press}>Update me</button>
          )}
          {note && <p className="muted" role="status">{note}</p>}
        </div>
      )}
      {counter.players?.length > 0 && (
        <details className="xp-counter-who">
          <summary>Who gained it</summary>
          <ol>
            {counter.players.map((p) => (
              <li key={p.name}><span>{p.name}</span><b>{amountText(counter.metric, p.gained)}</b></li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
