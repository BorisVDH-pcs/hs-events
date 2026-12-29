import { useState } from 'react';
import { amountText, counterLabel, counterShare, myAccountNote, teamReadNote } from '../../lib/xpTiles.js';

/** How many players are named before the rest fold away. */
const TOP = 5;

/**
 * How far the team is on a task that counts itself or on a shared GP total, who gained it, and the
 * button that has the whole team's XP read now. `me` (my accounts) and `reading` (how the team's
 * reading goes) come from regions_xp.
 */
export default function XpCounter({ counter, done = false, me, reading, onUpdateTeam }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const loot = counter.metric === 'gp';
  const wrong = myAccountNote(me);
  const read = teamReadNote(reading);
  const { metric, target, gained } = counter;
  const share = done ? 1 : counterShare(counter);
  const players = counter.players ?? [];
  const most = Number(players[0]?.gained) || 1;

  async function press() {
    setBusy(true); setNote(null);
    try {
      if (!(await onUpdateTeam())) setNote('Nothing to read yet: everyone was read in the last 15 minutes.');
    } catch (err) { setNote(err.message); } finally { setBusy(false); }
  }

  const row = (p) => (
    <li key={p.name}>
      <span>{p.name}</span><b>{amountText(metric, p.gained)}</b>
      <i style={{ width: `${Math.min(100, (Number(p.gained) / most) * 100)}%` }} />
    </li>
  );

  return (
    <div className={`xp-counter${done ? ' done' : ''}`}>
      <div className="xp-counter-card">
        <p className="xp-counter-now">
          <strong>{amountText(metric, gained)}</strong>
          <span>of {amountText(metric, target)} {counterLabel(metric)}</span>
        </p>
        <div className="xp-bar big" role="progressbar" aria-label="Team progress"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(share * 100)}>
          <i style={{ width: `${share * 100}%` }} />
        </div>
        <p className="xp-counter-left">
          <span className="muted">{done ? 'Target reached' : `${amountText(metric, Math.max(0, target - gained))} to go for the team`}</span>
          <b>{Math.floor(share * 100)}%</b>
        </p>
      </div>

      {counter.waiting > 0 && !done && (
        <p className="muted" role="status">
          Still reading the starting XP of {counter.waiting} account{counter.waiting === 1 ? '' : 's'}.
        </p>
      )}

      {players.length > 0 && (
        <div className="xp-counter-who">
          <h3>{loot ? 'Who brought it in' : 'Who gained it'}</h3>
          <ol>{players.slice(0, TOP).map(row)}</ol>
          {players.length > TOP && (
            <details>
              <summary>{players.length - TOP} more</summary>
              <ol>{players.slice(TOP).map(row)}</ol>
            </details>
          )}
        </div>
      )}

      {onUpdateTeam && !loot && (
        <div className="xp-counter-me">
          {wrong && <span className="xp-counter-warn" role="status">{wrong}</span>}
          {read && <span className="muted" role="status">{read}</span>}
          <button type="button" className="ghost" disabled={busy || reading?.asking > 0} onClick={press}>Update team</button>
          {note && <p className="muted" role="status">{note}</p>}
        </div>
      )}
      {!done && (
        <p className="muted xp-counter-how">
          {!loot ? 'No screenshots needed. New XP shows after the player logs out of the game.'
            : `It does not matter on which GP tile you hand in.${counter.dink_min
              ? ` With Dink, drops of ${amountText('gp', counter.dink_min)} or more count by themselves, so don’t hand those in again.` : ''}`}
        </p>
      )}
    </div>
  );
}
