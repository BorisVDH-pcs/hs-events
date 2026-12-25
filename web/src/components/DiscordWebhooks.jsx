import { useCallback, useEffect, useState } from 'react';
import { adminListWebhooks, adminSetWebhook, adminDeleteWebhook } from '../lib/supabase.js';
import { markerColor } from '../lib/snakes.js';
import CardHead from './CardHead.jsx';
import { SectionTitle } from './Icon.jsx';
import MoreMenu from './MoreMenu.jsx';
import { useConfirm } from './ConfirmDialog.jsx';

/**
 * Set up -> Discord: where this event posts. One row for the channel everybody
 * reads (shot_fired, ship_sunk, game_won, etc. — see is_team_private_event in
 * 0036/0039) and one per team (evidence_submitted and pet_jar_submitted go
 * only there — see 0040).
 *
 * What a kind of channel is sent is said once, above its rows. A row is a
 * paste box until it is connected; after that it is a switch, and the rest is
 * behind the dots. So setting up a game is one paste per row, and the page
 * says at a glance which channels are posting.
 *
 * `onChanged` fires after a webhook is saved or deleted. This panel owns its own
 * rows and reloads them itself, which was self-contained until the setup
 * checklist started reporting whether a game has a webhook at all. That count
 * lives in Admin, so a save here has to say so — otherwise the checklist keeps
 * claiming "none" until the page is reloaded.
 */
// What each channel is sent, per mode, so the notes describe this game and
// not battleships. Kept in step with discord_line and its per-mode helpers
// (snakes_discord_line, territory_discord_line, challenge_discord_line,
// regions_discord_line) and
// with is_team_private_event, which decides what goes to a team's channel:
// evidence everywhere, pet jars only in battleships, a place given up on only
// in territory. A challenge sends nothing team-private at all, so it shows no
// team channels (`team: null`).
const CHANNEL_NOTES = {
  battleships: {
    general: 'Shots fired, ships sunk and the win.',
    team: 'Only that team’s own evidence, pets and jars.',
  },
  bingo: {
    general: 'The start, each tile a team completes and the winner.',
    team: 'Only that team’s own evidence.',
  },
  snakes: {
    general: 'Dice rolls, snakes and ladders, completed tiles and the winner.',
    team: 'Only that team’s own evidence.',
  },
  territory: {
    general: 'Attacks, captured places and who rules the most land at the end.',
    team: 'Only that team’s own evidence and the places it gave up on.',
  },
  challenge: {
    general: 'The start, each figure a player submits or an organiser corrects, and the winner.',
    team: null,
  },
  // A region's tasks are secret from the teams that have not opened it, and
  // this channel is read by all of them, so a completed tile is announced by
  // its region and points, never by its name.
  regions: {
    general: 'Regions opened and completed, the winner, and every completed tile by its region and points, '
      + 'never which tile.',
    team: 'Only that team’s own evidence.',
  },
};

// The modes that give a team a colour of its own on the board.
const COLOURED = new Set(['snakes', 'territory', 'regions']);

export default function DiscordWebhooks({ gameId, gameTeams, mode, onChanged }) {
  const notes = CHANNEL_NOTES[mode] ?? CHANNEL_NOTES.battleships;
  const [rows, setRows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);
  const [confirm, confirmDialog] = useConfirm();

  const load = useCallback(async () => {
    try {
      const data = await adminListWebhooks(gameId);
      setRows(data ?? []);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoaded(true);
    }
  }, [gameId]);

  // Reload this panel, then tell the parent. Wrapped once so every save and
  // delete below goes through the same path and none can forget the second half.
  const refresh = useCallback(async () => {
    await load();
    onChanged?.();
  }, [load, onChanged]);

  useEffect(() => { setLoaded(false); load(); }, [load]);

  const byTeam = new Map(rows.filter((r) => r.team_id).map((r) => [r.team_id, r]));
  const general = rows.find((r) => !r.team_id) ?? null;
  const connected = gameTeams.filter((t) => byTeam.has(t.id)).length;

  const channel = (teamId, name, row, color = null) => (
    <WebhookRow
      // By game too: a half-pasted URL must not follow you to another event.
      key={`${gameId}:${teamId ?? 'general'}`}
      name={name}
      color={color}
      row={row}
      confirm={confirm}
      onSave={(url, enabled) => adminSetWebhook(gameId, teamId, url, enabled).then(refresh)}
      onDelete={() => adminDeleteWebhook(row.id).then(refresh)}
    />
  );

  return (
    <section className="card webhooks">
      {confirmDialog}
      <CardHead
        title="Discord"
        lead="Optional. Connect a channel and this event posts to it by itself."
        moreLabel="How to get a webhook URL"
        more={'In Discord, open the settings of the channel, then Integrations, Webhooks, New Webhook and Copy '
          + 'Webhook URL. Paste it here. You need the Manage Webhooks permission in that server.'
          + (notes.team ? ' Evidence is posted with the screenshot itself once an imgbb key is configured.' : '')}
      />

      {error && <p className="error" role="alert">{error}</p>}

      {!loaded ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <section className="webhook-group" aria-labelledby="webhooks-everyone">
            <h3 id="webhooks-everyone"><SectionTitle icon="announce">Everyone’s channel</SectionTitle></h3>
            <p className="muted">{notes.general} Announcements and reminders go here too.</p>
            <ul>{channel(null, 'General', general)}</ul>
          </section>

          {notes.team && (
            <section className="webhook-group" aria-labelledby="webhooks-teams">
              <h3 id="webhooks-teams">
                <SectionTitle icon="clan">Team channels</SectionTitle>
                {gameTeams.length > 0 && (
                  <span className="webhook-count">{connected} of {gameTeams.length} connected</span>
                )}
              </h3>
              <p className="muted">{notes.team}</p>
              {gameTeams.length === 0 ? (
                <p className="muted">No teams yet. Each one gets a row here once it is on the Teams page.</p>
              ) : (
                <ul>
                  {gameTeams.map((t) => channel(
                    t.id, t.name, byTeam.get(t.id) ?? null, COLOURED.has(mode) ? markerColor(t.slot) : null,
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}

const STATUS = { none: 'Not connected', on: 'Posting', off: 'Paused' };

/**
 * One channel. The status line reports what is stored, never what is typed in
 * the box: an organiser checking whether this event will post needs the saved
 * state.
 */
function WebhookRow({ name, color, row, confirm, onSave, onDelete }) {
  const [url, setUrl] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const status = !row ? 'none' : row.enabled ? 'on' : 'off';

  async function act(fn, done = null) {
    setBusy(true); setError(null); setNotice(null);
    try {
      await fn();
      setUrl(''); setEditing(false); setNotice(done);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  // admin_set_webhook posts a "Webhook connected" line when the channel starts
  // pointing somewhere new: a new URL, or switched back on.
  const HELLO = 'A “Webhook connected” message should now be in that Discord channel.';

  function connect(e) {
    e.preventDefault();
    const next = url.trim();
    if (!next) return;
    // A paused channel stays paused when its URL changes.
    const enabled = row?.enabled ?? true;
    act(() => onSave(next, enabled), enabled && next !== row?.url ? HELLO : 'Saved.');
  }

  async function remove() {
    if (!(await confirm(
      `${name} stops posting to Discord. To connect it again you need its webhook URL.`,
      { title: 'Remove this webhook?', confirmLabel: 'Remove', danger: true },
    ))) return;
    act(onDelete);
  }

  return (
    <li className="webhook">
      <div className="webhook-name">
        {color && <i style={{ background: color }} aria-hidden="true" />}
        <div>
          <strong>{name}</strong>
          <span className={`webhook-status ${status}`}>{STATUS[status]}</span>
        </div>
      </div>

      {row && !editing ? (
        <div className="webhook-controls">
          {/* A checkbox underneath, so it keeps the keyboard and screen-reader
              behaviour the platform already gives one. */}
          <label className="switch">
            <input
              type="checkbox"
              role="switch"
              checked={row.enabled}
              disabled={busy}
              aria-label={`Post ${name} events to Discord`}
              onChange={(e) => {
                const on = e.target.checked;
                act(() => onSave(row.url, on), on ? HELLO : null);
              }}
            />
            <span className="switch-track" aria-hidden="true" />
          </label>
          <MoreMenu
            label={`More for ${name}`}
            title={name}
            disabled={busy}
            items={[
              { key: 'url', label: 'Change URL', onSelect: () => { setEditing(true); setNotice(null); } },
              { key: 'remove', label: 'Remove', danger: true, onSelect: remove },
            ]}
          />
        </div>
      ) : (
        <form className="webhook-form" onSubmit={connect}>
          <input
            type="password"
            value={url}
            placeholder={row ? 'Paste the new URL' : 'Paste the webhook URL'}
            aria-label={`Webhook URL for ${name}`}
            autoComplete="off"
            autoFocus={editing}
            onChange={(e) => { setUrl(e.target.value); setError(null); setNotice(null); }}
          />
          <button type="submit" disabled={busy || url.trim() === ''}>
            {busy ? 'Saving…' : row ? 'Save' : 'Connect'}
          </button>
          {row && (
            <button
              type="button" className="ghost" disabled={busy}
              onClick={() => { setEditing(false); setUrl(''); setError(null); }}
            >
              Cancel
            </button>
          )}
        </form>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="webhook-notice" role="status">✓ {notice}</p>}
    </li>
  );
}
