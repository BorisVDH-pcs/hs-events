import { REMIND_CHOICES } from '../lib/groupFun.js';

/**
 * Configure -> Game: the optional extras of one event. Both are off until an
 * organiser turns them on, and neither shows on a database without the
 * migration that brought its column.
 */

/** Bingo: extra points per full row or column (admin_set_line_bonus). */
export function LineBonus({ game, busy, onSave }) {
  const points = game.line_bonus;
  if (typeof points !== 'number') return null;
  const open = game.status === 'setup' || game.status === 'placement';
  if (!open && points === 0) return null;
  // What has been set by hand on the server is always in the list.
  const choices = [...new Set([0, 1, 2, 3, 5, 10, points])].sort((a, b) => a - b);

  return (
    <label className="switch-row game-extra">
      <span className="switch-label">
        Line bonus
        <span className="muted">
          Extra points for a full row or column
          {!open && '. Fixed once the bingo has started.'}
        </span>
      </span>
      <select value={points} disabled={busy || !open} onChange={(e) => onSave(Number(e.target.value))}>
        {choices.map((n) => <option key={n} value={n}>{n === 0 ? 'Off' : `+${n} per line`}</option>)}
      </select>
    </label>
  );
}

/** A Discord message ahead of the start and of the end (admin_set_reminders). */
export function GameReminders({ game, busy, hasWebhook, onSave }) {
  if (game.remind_minutes === undefined || game.status === 'finished') return null;
  const minutes = game.remind_minutes;
  const choices = minutes == null || REMIND_CHOICES.some((c) => c.minutes === minutes)
    ? REMIND_CHOICES
    : [...REMIND_CHOICES, { minutes, label: `${minutes} minutes before` }];

  return (
    <label className="switch-row game-extra">
      <span className="switch-label">
        Reminders
        <span className="muted">
          A message before the start and the end
          {minutes != null && !hasWebhook && '. No Discord channel is set up yet, so it only reaches the activity feed.'}
        </span>
      </span>
      <select
        value={minutes ?? ''} disabled={busy}
        onChange={(e) => onSave(e.target.value === '' ? null : Number(e.target.value))}
      >
        <option value="">Off</option>
        {choices.map((c) => <option key={c.minutes} value={c.minutes}>{c.label}</option>)}
      </select>
    </label>
  );
}
