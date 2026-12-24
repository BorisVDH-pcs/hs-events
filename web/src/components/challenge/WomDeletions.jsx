import { useCallback, useEffect, useState } from 'react';
import {
  adminWomDeletionCode, adminWomDeletionRetry, adminWomDeletionSetAside, adminWomDeletions,
} from '../../lib/supabase.js';
import { womCompetitionUrl, womDeletionState, womDeletionsPoll } from '../../lib/challenge.js';
import CardHead from '../CardHead.jsx';

const when = (iso) => (iso
  ? new Date(iso).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })
  : '');

/**
 * What deleting a challenge asked of Wise Old Man, and what WOM said back.
 *
 * Since 20261221130000 deleting an event sends WOM a delete for its
 * competition, with the verification code. WOM answers after the delete has
 * already happened here, so the answer cannot be said in the dialog; it is said
 * here instead. In October the only sign that a delete had failed was the
 * competition still being on wiseoldman.net, and nobody looked.
 *
 * Shown on the Games pane to whoever runs challenges, and only when there is
 * something on the list: a request still waiting, one answered in the last
 * day, or one WOM refused or never answered, which stays until somebody tries
 * again or sets it aside. The list never carries a code: "Show code" fetches
 * one, for deleting the competition by hand.
 *
 * It reads the list itself rather than through the console's `run`, so a
 * background read neither greys out every button nor replaces the notice at
 * the top. A console ahead of its migration has no such function to call;
 * until the first read works the card says nothing at all.
 */
export default function WomDeletions({ refreshKey = 0, confirm }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [codes, setCodes] = useState({});
  const [working, setWorking] = useState(null);

  const load = useCallback(async () => {
    try {
      setRows((await adminWomDeletions()) ?? []);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  // Read again while WOM has not answered. womDeletionsPoll says how soon.
  const poll = womDeletionsPoll(rows);
  useEffect(() => {
    if (!poll) return undefined;
    const t = setTimeout(load, poll);
    return () => clearTimeout(t);
  }, [poll, rows, load]);

  if (!rows?.length) return null;

  const act = async (requestId, fn) => {
    setWorking(requestId);
    setError('');
    try {
      await fn();
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setWorking(null);
    }
  };

  const reveal = (r) => act(r.request_id, async () => {
    const code = await adminWomDeletionCode(r.request_id);
    setCodes((c) => ({ ...c, [r.competition_id]: code ?? '' }));
  });

  const retry = (r) => act(r.request_id, () => adminWomDeletionRetry(r.request_id));

  const setAside = async (r) => {
    if (confirm && !(await confirm(
      `Stop asking Wise Old Man to delete competition ${r.competition_id}. `
        + 'Its verification code is dropped, so nobody can ask again from here.',
      {
        title: 'Set this delete aside?',
        confirmLabel: 'Set it aside',
        details: 'Do this once it has been deleted on wiseoldman.net by hand, '
          + 'or if it should stay there after all.',
      },
    ))) return;
    await act(r.request_id, () => adminWomDeletionSetAside(r.request_id));
    setCodes((c) => {
      const next = { ...c };
      delete next[r.competition_id];
      return next;
    });
  };

  // WOM's own words, quoted, ending in a full stop exactly once.
  const quoted = (detail) => (detail
    ? `: “${detail}”${/[.!?]$/.test(detail) ? '' : '.'}`
    : '.');

  const say = (r) => {
    const s = r.status_code ? ` (${r.status_code})` : '';
    switch (r.outcome) {
      case null:
        return 'Sent. Its answer shows here as soon as it arrives.';
      case 'deleted':
        return 'Gone from wiseoldman.net. Its code has been dropped.';
      case 'already_gone':
        return 'Wise Old Man no longer had it — deleted there by hand, perhaps. Its code has been dropped.';
      case 'refused':
        return `Wise Old Man refused${s}${quoted(r.detail)} `
          + 'The competition is still on wiseoldman.net.';
      default:
        return `No answer arrived${r.detail ? ` (${r.detail})` : ''}. `
          + 'It may or may not have been deleted: the link says which.';
    }
  };

  return (
    <section className="card wom-deletions">
      <CardHead
        title="Wise Old Man deletes"
        lead="Deleting an event deletes its Wise Old Man competition too. This is what Wise Old Man answered."
        more={'The answer arrives after the event is already gone here, so it cannot be shown in the '
          + 'delete dialog. A refused or unanswered delete stays on this list until it is tried again '
          + 'or set aside; the rest drop off after a day. The verification code is kept only until '
          + 'Wise Old Man confirms the competition is gone.'}
      />
      <ul className="wom-deletion-list">
        {rows.map((r) => {
          const state = womDeletionState(r);
          // Gone with the row's own code: once WOM confirms, it is dropped.
          const code = r.has_code ? codes[r.competition_id] : undefined;
          const busy = working === r.request_id;
          return (
            <li key={r.request_id} className="wom-deletion">
              <div className="wom-deletion-head">
                <strong>{r.game_name || 'A deleted event'}</strong>
                <a href={womCompetitionUrl(r.competition_id)} target="_blank" rel="noreferrer noopener">
                  competition {r.competition_id} ↗
                </a>
                <span className={`pill ${state.tone}`}>{state.label}</span>
              </div>
              <p className="wom-deletion-say">{say(r)}</p>
              <p className="muted wom-deletion-meta">
                Asked {when(r.requested_at)}{r.requested_by ? ` by ${r.requested_by}` : ''}
                {r.attempts > 1 ? ` · attempt ${r.attempts}` : ''}
              </p>
              {code !== undefined && (
                <div className="challenge-wom-secret">
                  <span className="challenge-figure-label">Verification code</span>
                  <div className="challenge-wom-secret-body">
                    <code>{code || 'none on record'}</code>
                  </div>
                </div>
              )}
              {state.open && (
                <div className="row">
                  {state.retry && (
                    <button type="button" disabled={busy} onClick={() => retry(r)}>
                      {busy ? 'Working…' : 'Try again'}
                    </button>
                  )}
                  {state.reveal && code === undefined && (
                    <button type="button" className="ghost" disabled={busy} onClick={() => reveal(r)}>
                      Show code
                    </button>
                  )}
                  <button type="button" className="ghost" disabled={busy} onClick={() => setAside(r)}>
                    Set aside
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p className="error">{error}</p>}
    </section>
  );
}
