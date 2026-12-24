import { useCallback, useEffect, useState } from 'react';
import { adminAnnounce, adminRemoveAnnouncement, listAnnouncements } from '../lib/supabase.js';
import { ANNOUNCEMENT_MAX } from '../lib/groupFun.js';
import CardHead from './CardHead.jsx';
import { useConfirm } from './ConfirmDialog.jsx';

/**
 * Track -> Announce: write to everybody in the event at once.
 *
 * Self-contained -- its own reads, its own confirm -- so it can sit anywhere
 * in the console that knows which game is open.
 */
export default function AnnounceCard({ game, hasWebhook = null }) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [confirm, confirmDialog] = useConfirm();
  const left = ANNOUNCEMENT_MAX - text.trim().length;

  const load = useCallback(async () => {
    try { setSent(await listAnnouncements([game.id])); } catch (err) { setError(err.message); }
  }, [game.id]);
  useEffect(() => { load(); }, [load]);

  async function act(fn, done) {
    setBusy(true); setError(null); setNotice(null);
    try {
      await fn();
      setNotice(done);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const message = text.trim();
    // Asked first: it cannot be called back from Discord.
    if (!(await confirm(
      `“${message}”\n\n${hasWebhook === false
        ? 'It appears on every open screen of this event. No Discord channel is set up, so it is not posted there.'
        : 'It appears on every open screen of this event, and in its Discord channel if one is set up.'}`,
      { title: 'Send this announcement?', confirmLabel: 'Send it' },
    ))) return;
    await act(async () => { await adminAnnounce(game.id, message); setText(''); }, 'Sent.');
  }

  return (
    <section className="card announce-card">
      {confirmDialog}
      <CardHead
        title="Announce"
        lead="A message to everybody in this event, on every open screen and in Discord."
        more={'Players see it across the top of the site until they press Got it, for a day at most. It stays '
          + 'in the activity feed. Only the newest one is shown at the top. Taking one down removes it from '
          + 'the site; what Discord already posted stays there.'}
      />
      <label className="announce-field">
        <span className="muted">Message</span>
        <textarea
          rows={3}
          value={text}
          placeholder="Last hour! Tile C4 also accepts the ornament kit."
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <div className="row">
        <button disabled={busy || left < 0 || left === ANNOUNCEMENT_MAX} onClick={send}>Send to everyone</button>
        <span className={left < 0 ? 'error' : 'muted'}>
          {left < 0 ? `${-left} characters too long` : `${left} characters left`}
        </span>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="muted" role="status">✓ {notice}</p>}

      {sent.length > 0 && (
        <ul className="announce-sent">
          {sent.map((a) => (
            <li key={a.id}>
              <p>
                {a.payload?.message}
                <span className="muted">
                  {a.payload?.by_name ?? 'An organiser'} · {new Date(a.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
              </p>
              <button
                className="ghost" disabled={busy}
                onClick={async () => {
                  if (!(await confirm(
                    'It goes from the site. If it was posted in Discord, delete it there yourself.',
                    { title: 'Take this announcement down?', confirmLabel: 'Take it down', danger: true },
                  ))) return;
                  act(() => adminRemoveAnnouncement(a.id), 'Taken down.');
                }}
              >
                Take down
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
