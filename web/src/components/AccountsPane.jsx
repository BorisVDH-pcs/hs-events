import { useEffect, useState } from 'react';
import { adminAllProfileAccounts } from '../lib/supabase.js';
import CardHead from './CardHead.jsx';
import MoreMenu from './MoreMenu.jsx';
import PasswordResetDialog from './PasswordResetDialog.jsx';
import { PickCell } from './Pick.jsx';
import PlayerAccountsDialog from './PlayerAccountsDialog.jsx';

/**
 * Console -> Accounts: everybody who plays, and who may run what.
 *
 * Two tabs because they are two jobs. Finding one player among sixty is the
 * daily one; handing out modes happens a few times a year and was buried under
 * the list. Both stay mounted, so ticks not yet saved survive a look at the
 * other tab.
 */
export default function AccountsPane({
  profiles, moderators, modes, busy, confirm,
  resets, deletions, onOpenLog, onReset, onDelete, onSaveModerators,
}) {
  const [tab, setTab] = useState('players');
  // Same reasoning as the roster picker: an admin account is not a player.
  const players = profiles.filter((p) => !p.is_admin);

  return (
    <div className="config-pane">
      <div className="tabs accounts-tabs" role="tablist" aria-label="Accounts">
        {[
          ['players', 'Players', players.length],
          ['moderators', 'Moderators', moderators.length],
        ].map(([key, label, n]) => (
          <button
            key={key} type="button" role="tab" aria-selected={tab === key}
            className={tab === key ? 'on' : ''} onClick={() => setTab(key)}
          >
            {label} <span>{n}</span>
          </button>
        ))}
      </div>

      <div role="tabpanel" aria-label="Players" hidden={tab !== 'players'}>
        <Players
          players={players} busy={busy} confirm={confirm}
          resets={resets} deletions={deletions} onOpenLog={onOpenLog}
          onReset={onReset} onDelete={onDelete}
        />
      </div>
      <div role="tabpanel" aria-label="Moderators" hidden={tab !== 'moderators'}>
        <Moderators
          profiles={profiles} moderators={moderators} modes={modes}
          busy={busy} confirm={confirm} onSave={onSaveModerators}
        />
      </div>
    </div>
  );
}

/**
 * Every player, and the only account-recovery path in an app with no real
 * mailbox to send a reset link to: an organiser sets the password.
 */
function Players({ players, busy, confirm, resets, deletions, onOpenLog, onReset, onDelete }) {
  const [query, setQuery] = useState('');
  const [namelessOnly, setNamelessOnly] = useState(false);
  const [target, setTarget] = useState(null);
  // Separate from `target`: looking somebody up is not the first half of
  // resetting their password, and the two dialogs must not fight over one slot.
  const [viewing, setViewing] = useState(null);

  // Every name every player has told the site, keyed by profile. Null until
  // the read lands, so a player is only ever called nameless once we know.
  // Loaded here rather than by the console: nothing else reads it, and it is
  // read fresh each time the pane opens, which is when anybody looks at it.
  const [rsns, setRsns] = useState(null);
  useEffect(() => {
    let live = true;
    adminAllProfileAccounts()
      .then((rows) => {
        if (!live) return;
        const byProfile = {};
        for (const r of rows) (byProfile[r.profile_id] ??= []).push(r);
        setRsns(byProfile);
      })
      // Fails soft, and stays null: a read that failed knows nothing about
      // who has no name.
      .catch(() => {});
    return () => { live = false; };
  }, []);

  // One feed rather than two disclosures — the whole point of the log is a
  // quick "did I actually do that", and reset vs delete is one word to add,
  // not a reason to make an admin open two panels to find an entry.
  const activity = [
    ...resets.map((r) => ({ ...r, kind: 'reset' })),
    ...deletions.map((d) => ({ ...d, kind: 'delete' })),
  ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  const nameless = (p) => rsns !== null && !rsns[p.id]?.length;
  const namelessCount = players.filter(nameless).length;
  const filtered = namelessOnly && namelessCount > 0;

  // Spaces, underscores and hyphens are the same character in a RuneScape
  // name, so "zezima alt" has to find Zezima_Alt. Folded on both sides.
  const fold = (t) => (t ?? '').toLowerCase().replace(/[\s_-]+/g, '');
  const q = fold(query);
  // What the search hit when the player name alone does not explain it.
  const foundBy = (p) => (!q || fold(p.display_name).includes(q)
    ? []
    : (rsns?.[p.id] ?? []).map((a) => a.rsn).filter((rsn) => fold(rsn).includes(q)));
  const shown = players
    .filter((p) => !filtered || nameless(p))
    .filter((p) => fold(p.display_name).includes(q) || foundBy(p).length > 0);

  return (
    <section className="card">
      <div className="account-tools">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search a player or RuneScape name…"
          aria-label="Search a player or RuneScape name"
          disabled={players.length === 0}
        />
        {namelessCount > 0 && (
          <div className="review-tabs" role="group" aria-label="Which players to show">
            {[
              [false, 'Everyone', players.length],
              [true, 'No RuneScape name', namelessCount],
            ].map(([only, label, n]) => (
              <button
                key={label} type="button" aria-pressed={filtered === only}
                className={`review-tab${filtered === only ? ' on' : ''}`}
                onClick={() => setNamelessOnly(only)}
              >
                {label} <span className="review-tab-n">{n}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <ul className="account-list">
        {shown.map((p) => (
          <li key={p.id}>
            <span className="account-who">
              {/* Set or not set, and nothing about which names: those are
                  under the three dots. Printing only the names that differ
                  made the players without a line look unlinked. */}
              <strong>
                {p.display_name}
                {rsns?.[p.id]?.length > 0 && (
                  <span className="account-set" role="img" aria-label="RuneScape name set" title="RuneScape name set">✓</span>
                )}
              </strong>
              {nameless(p) && <span className="account-rsns none">No RuneScape name yet</span>}
              {foundBy(p).length > 0 && <span className="account-rsns">{foundBy(p).join(', ')}</span>}
            </span>
            <MoreMenu
              label={`More for ${p.display_name}`}
              title={p.display_name}
              items={[
                // First, because it is the one an organiser reaches for most
                // and the only one of the three that changes nothing.
                { key: 'names', label: 'RuneScape names', onSelect: () => setViewing(p) },
                { key: 'reset', label: 'Reset password', disabled: busy, onSelect: () => setTarget(p) },
                {
                  key: 'delete', label: 'Delete account', danger: true, disabled: busy,
                  onSelect: async () => {
                    // Same guard as deleting a game: hold the confirm button
                    // disabled until the name is typed, so a stray click can
                    // never wipe a real player's account.
                    if (!(await confirm(
                      `Delete ${p.display_name}'s account — their profile, team membership and any locked-in tiles.`,
                      { title: 'Delete this account?', confirmLabel: 'Delete it', danger: true, requireText: p.display_name }
                    ))) return;
                    onDelete(p.id, p.display_name);
                  },
                },
              ]}
            />
          </li>
        ))}
        {shown.length === 0 && (
          <li className="muted">{q ? `Nothing matches “${query}”.` : 'Nobody has an account yet.'}</li>
        )}
      </ul>

      {/* Closed by default: opening Accounts to reset one password should not
          also hand back a scrollable history every single time. */}
      <details className="account-log" onToggle={(e) => { if (e.target.open) onOpenLog(); }}>
        <summary>Recent activity</summary>
        {activity.length === 0 ? (
          <p className="muted">Nothing yet.</p>
        ) : (
          <ul>
            {activity.map((a) => (
              <li key={`${a.kind}-${a.id}`}>
                <span>
                  {a.kind === 'delete' ? 'Deleted ' : 'Reset password for '}
                  <strong>{a.target_display_name}</strong>
                </span>
                <span>{new Date(a.created_at).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </details>

      {viewing && (
        <PlayerAccountsDialog player={viewing} onClose={() => setViewing(null)} />
      )}

      {target && (
        <PasswordResetDialog
          player={target}
          busy={busy}
          onCancel={() => setTarget(null)}
          onSave={async (password) => {
            if (await onReset(target.id, password)) setTarget(null);
          }}
        />
      )}
    </section>
  );
}

/**
 * Hand an account the modes it may run.
 *
 * A moderator holds modes, not games: tick Challenge and they run every
 * challenge on the site, including ones another organiser set up. There is no
 * narrower grant to offer — `may_manage_game` joins `moderator_modes` to the
 * game's mode and stops there — so the screen says so rather than implying a
 * per-event permission that does not exist.
 *
 * Admins are not listed. `admin_set_moderator_modes` refuses them, because
 * `is_admin()` already covers every mode and unticking a box for one would
 * read as taking something away while taking nothing away.
 */
function Moderators({ profiles, moderators, modes, busy, confirm, onSave }) {
  // Rows the admin has touched but not saved. A player picked from the list
  // below starts here with nothing ticked; an existing moderator's row lands
  // here the moment a box changes.
  const [draft, setDraft] = useState({});
  // The one row folded out on a phone. A wide screen shows every tick.
  const [openRow, setOpenRow] = useState(null);

  const saved = new Map(moderators.map((m) => [m.profile_id, m.modes ?? []]));
  const nameOf = (id) => profiles.find((p) => p.id === id)?.display_name
    ?? moderators.find((m) => m.profile_id === id)?.display_name
    ?? 'unknown';

  const rows = [...new Set([...saved.keys(), ...Object.keys(draft)])]
    .map((id) => ({
      id,
      name: nameOf(id),
      was: saved.get(id) ?? [],
      now: draft[id] ?? saved.get(id) ?? [],
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // An admin has nothing to be granted, and anyone already on screen is not a
  // candidate twice over.
  const candidates = profiles
    .filter((p) => !p.is_admin && !saved.has(p.id) && !draft[p.id])
    .sort((a, b) => a.display_name.localeCompare(b.display_name));

  const toggle = (row, key, on) => setDraft((d) => ({
    ...d,
    [row.id]: on ? [...row.now, key] : row.now.filter((k) => k !== key),
  }));

  const forget = (id) => setDraft(({ [id]: _dropped, ...rest }) => rest);

  const changed = rows.filter((row) => row.now.length !== row.was.length
    || row.now.some((k) => !row.was.includes(k)));

  // In the order of the columns, whatever order they were ticked in.
  const runs = (row) => {
    if (row.now.length === 0) return 'Nothing yet';
    if (modes.every((m) => row.now.includes(m.key))) return 'Everything';
    return modes.filter((m) => row.now.includes(m.key)).map((m) => m.label).join(', ');
  };

  async function save() {
    // Unticking the last box demotes them, and the row then vanishes — worth
    // asking first, because nothing left on screen would say what had happened.
    const demoted = changed.filter((row) => row.now.length === 0).map((row) => row.name);
    if (demoted.length > 0 && !(await confirm(
      demoted.length === 1
        ? `${demoted[0]} goes back to being an ordinary player and loses the console.`
        : `${demoted.join(', ')} go back to being ordinary players and lose the console.`,
      { title: `Take every mode from ${demoted.join(', ')}?`, confirmLabel: 'Take them', danger: true }
    ))) return;
    const ok = await onSave(changed.map((row) => ({ id: row.id, name: row.name, modes: row.now })));
    if (ok) { setDraft({}); setOpenRow(null); }
  }

  return (
    <section className="card">
      <CardHead
        title="Moderators"
        lead="Moderators run the kinds of event you tick."
        more={(
          <>
            Making them, starting them, judging the evidence and ending them. They
            hold the <em>mode</em> rather than one event, so ticking Challenge hands
            them every challenge on the site, including ones somebody else set up.
            Wiping a game’s progress, the suggestion queue and this screen stay yours.
          </>
        )}
      />

      {rows.length === 0 ? (
        <p className="muted">Nobody runs anything yet — every event is an admin’s to run.</p>
      ) : (
        <div className="mod-table" style={{ '--mod-cols': modes.length }}>
          <div className="mod-row mod-head" aria-hidden="true">
            <span />
            {modes.map((m) => <span key={m.key}>{m.label}</span>)}
          </div>
          {rows.map((row) => {
            const open = openRow === row.id;
            return (
              <div key={row.id} className={`mod-row${open ? ' open' : ''}`} role="group" aria-label={row.name}>
                <div className="mod-who">
                  <strong>{row.name}</strong>
                  <span className="mod-runs">{runs(row)}</span>
                  {row.was.length === 0 && (
                    // Picked by mistake. Nothing has been sent, so this is a
                    // way off the screen rather than an action.
                    <button type="button" className="link" disabled={busy} onClick={() => forget(row.id)}>
                      Remove
                    </button>
                  )}
                </div>
                <button
                  type="button" className="link mod-toggle" aria-expanded={open}
                  aria-label={`${open ? 'Close' : 'Change'} ${row.name}`}
                  onClick={() => setOpenRow(open ? null : row.id)}
                >
                  {open ? 'Close' : 'Change'}
                </button>
                <div className="mod-cells">
                  {modes.map((m) => (
                    <PickCell
                      key={m.key}
                      checked={row.now.includes(m.key)}
                      disabled={busy}
                      onChange={(e) => toggle(row, m.key, e.target.checked)}
                      label={m.label}
                      row={row.name}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {changed.length > 0 && (
        <div className="mod-save">
          <p className="muted">Not saved yet: {changed.map((row) => row.name).join(', ')}</p>
          <button type="button" className="ghost" disabled={busy} onClick={() => setDraft({})}>Undo</button>
          <button type="button" disabled={busy} onClick={save}>Save changes</button>
        </div>
      )}

      <label className="role-add">
        Add a moderator
        <select
          value=""
          disabled={busy || candidates.length === 0}
          onChange={(e) => {
            const id = e.target.value;
            if (!id) return;
            setDraft((d) => ({ ...d, [id]: [] }));
            setOpenRow(id);
          }}
        >
          <option value="">Pick an account…</option>
          {candidates.map((p) => (
            <option key={p.id} value={p.id}>{p.display_name}</option>
          ))}
        </select>
      </label>
    </section>
  );
}
