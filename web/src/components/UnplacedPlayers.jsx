import { useState } from 'react';
import MoreMenu from './MoreMenu.jsx';
import { SectionTitle } from './Icon.jsx';
import DealTeams from './DealTeams.jsx';

/** Under this many names a list is quicker to read than to search. */
const SEARCH_FROM = 13;

// Spacing and case are what the database folds in a RuneScape name, so
// "Sanchez" is not shown a second time behind "sanchez".
const fold = (t) => (t ?? '').replace(/\s+/g, '').toLowerCase();

/**
 * Configure -> Teams: everybody without a team, once, and what gets them on
 * one: deal the sign-ups at random, or tick names and pick a team.
 *
 * SIGN-UPS FIRST. While anybody has signed up they are the list; everyone else
 * with an account is one press away and ticks into the same batch, because a
 * sign-up is a shortlist and not a gate. An event without sign-ups shows
 * everyone at once.
 */
export default function UnplacedPlayers({
  game, teams, profiles, members, signups, busy, confirm, onDeal, onAddMany, onRemoveSignup,
}) {
  const [query, setQuery] = useState('');
  const [checked, setChecked] = useState(() => new Set());
  const [teamId, setTeamId] = useState('');
  const [widened, setWidened] = useState(false);
  // The chosen team, or the first one while none is chosen -- or the chosen
  // one has just been deleted.
  const team = teams.find((t) => t.id === teamId) ?? teams[0] ?? null;

  const taken = new Set(members.filter((m) => teams.some((t) => t.id === m.team_id)).map((m) => m.profile_id));
  const signupOf = new Map(signups.map((s) => [s.profile_id, s]));
  // Admin accounts run the event, so one is only listed after signing up.
  const free = profiles.filter((p) => !taken.has(p.id) && (!p.is_admin || signupOf.has(p.id)));
  const waiting = free.filter((p) => signupOf.has(p.id));
  const others = free.length - waiting.length;
  const everyone = widened || signups.length === 0;
  const pool = everyone ? free : waiting;

  const q = query.trim().toLowerCase();
  const searchable = pool.length >= SEARCH_FROM;
  const rsnOf = (p) => {
    const rsn = signupOf.get(p.id)?.rsn;
    return rsn && fold(rsn) !== fold(p.display_name) ? rsn : null;
  };
  const matches = q && searchable
    ? pool.filter((p) => `${p.display_name} ${rsnOf(p) ?? ''}`.toLowerCase().includes(q))
    : pool;
  // Worked out against the live list every time, so somebody ticked here and
  // placed in another tab never makes it into the batch.
  const selected = matches.filter((p) => checked.has(p.id));
  const allChecked = matches.length > 0 && selected.length === matches.length;

  const tick = (ids, on) => setChecked((prev) => {
    const next = new Set(prev);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    return next;
  });

  return (
    <section className="card free-players">
      <h3>
        <SectionTitle icon="clan">No team yet</SectionTitle>
        <span className="card-count">
          {signups.length > 0
            ? `${waiting.length} of ${signups.length} sign-up${signups.length === 1 ? '' : 's'}`
            : `${free.length} player${free.length === 1 ? '' : 's'}`}
        </span>
      </h3>

      <DealTeams
        game={game} teams={teams} members={members} signups={signups}
        busy={busy} confirm={confirm} onDeal={onDeal}
      />

      {pool.length === 0 && (
        <p className="muted">
          {everyone ? 'Everyone available is already on a team.' : 'Everybody who signed up is on a team.'}
        </p>
      )}
      {pool.length > 0 && (
        <>
          {searchable && (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${pool.length} players…`}
              aria-label="Search players without a team"
            />
          )}
          <ul className="team-add-list">
            {matches.map((p) => (
              <li key={p.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={checked.has(p.id)}
                    onChange={() => tick([p.id], !checked.has(p.id))}
                  />
                  <span>
                    {p.display_name}
                    {rsnOf(p) && <span className="muted"> · {rsnOf(p)}</span>}
                    {/* Only in the wide view: in the shortlist everybody has. */}
                    {everyone && signupOf.has(p.id) && <span className="muted"> · signed up</span>}
                  </span>
                </label>
                {signupOf.has(p.id) && (
                  <MoreMenu
                    label={`More for ${p.display_name}`}
                    title={p.display_name}
                    disabled={busy}
                    items={[{
                      key: 'signup', label: 'Remove sign-up', danger: true,
                      onSelect: () => onRemoveSignup(p.id, p.display_name),
                    }]}
                  />
                )}
              </li>
            ))}
            {matches.length === 0 && <li className="muted">Nothing matches “{query}”.</li>}
          </ul>
          <div className="team-add-footer">
            <label className="team-add-all">
              <input
                type="checkbox"
                checked={allChecked}
                onChange={() => tick(matches.map((p) => p.id), !allChecked)}
                disabled={matches.length === 0}
              />
              Select all
            </label>
            {team ? (
              <span className="team-add-go">
                <label className="team-add-to">
                  To
                  <select value={team.id} onChange={(e) => setTeamId(e.target.value)} aria-label="Team to add them to">
                    {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </label>
                <button
                  disabled={busy || selected.length === 0}
                  onClick={() => {
                    onAddMany(team.id, selected.map((p) => p.id));
                    setChecked(new Set());
                  }}
                >
                  Add{selected.length > 0 ? ` ${selected.length}` : ''}
                </button>
              </span>
            ) : (
              <span className="muted">Add a team first.</span>
            )}
          </div>
        </>
      )}
      {signups.length > 0 && others > 0 && (
        <button type="button" className="ghost free-players-widen" onClick={() => setWidened((v) => !v)}>
          {widened ? 'Show only who signed up' : `Add someone who did not sign up (${others})`}
        </button>
      )}
    </section>
  );
}
