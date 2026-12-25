import { useState } from 'react';
import MoreMenu from './MoreMenu.jsx';
import { SectionTitle } from './Icon.jsx';
import TeamNameEditor from './TeamNameEditor.jsx';
import { markerColor } from '../lib/snakes.js';

/**
 * An event's teams, one card each: name, captain, and who is on it.
 *
 * Names and rosters were two cards, so every team was on the page twice, and
 * each row carried its buttons in the open. What you do to a team or a player
 * is behind its three dots now, and what is left is a list you can read.
 *
 *   needsCaptain  the game cannot start without one, so a team that has none
 *                 says so in the to-do colour
 *   canDelete     before the start, in the modes with any number of teams
 *   signedUp      who signed up, by id: their sign-up can be removed here
 *   addTeam       the form that adds one, or null when teams are fixed
 */
export default function AdminTeams({
  teams, profiles, members, needsCaptain, canDelete, busy,
  onRenamed, onDelete, onSet, onRemove, addTeam, signedUp, onRemoveSignup,
}) {
  const [adding, setAdding] = useState(false);
  const players = members.filter((m) => teams.some((t) => t.id === m.team_id)).length;
  return (
    <section className="card">
      <header className="page-head">
        <div>
          <h3><SectionTitle icon="clan">Teams</SectionTitle></h3>
          <p className="muted">
            {teams.length} team{teams.length === 1 ? '' : 's'}, {players} player{players === 1 ? '' : 's'}
          </p>
        </div>
        {addTeam && (
          <button type="button" className="ghost" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
            {adding ? 'Close' : '+ Add team'}
          </button>
        )}
      </header>
      {addTeam && adding && addTeam}
      <div className="team-cards">
        {teams.map((t) => (
          <TeamCard
            key={t.id}
            team={t}
            // Captains first: they are who an organiser is scanning for. The
            // sort is stable, so everyone else stays in the order they joined.
            roster={members
              .filter((m) => m.team_id === t.id)
              .sort((a, b) => (b.role === 'captain') - (a.role === 'captain'))}
            profiles={profiles}
            needsCaptain={needsCaptain}
            busy={busy}
            onRenamed={onRenamed}
            onDelete={canDelete ? () => onDelete(t) : null}
            onSet={onSet}
            onRemove={onRemove}
            signedUp={signedUp}
            onRemoveSignup={onRemoveSignup}
          />
        ))}
      </div>
    </section>
  );
}

function TeamCard({
  team, roster, profiles, needsCaptain, busy, onRenamed, onDelete, onSet, onRemove, signedUp, onRemoveSignup,
}) {
  // Shut on a phone, where five rosters of twelve are a very long page and the
  // line under each name already answers the usual question.
  const [open, setOpen] = useState(() => !window.matchMedia('(max-width: 900px)').matches);
  const [renaming, setRenaming] = useState(false);
  const nameOf = (id) => profiles.find((p) => p.id === id)?.display_name ?? 'unknown';
  const captains = roster.filter((m) => m.role === 'captain').map((m) => nameOf(m.profile_id));

  return (
    <article className="team-card">
      <header>
        <button type="button" className="team-card-open" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <i style={{ background: markerColor(team.slot) }} aria-hidden="true" />
          <span>
            <strong>{team.name}</strong>
            <span className="muted">
              {roster.length} player{roster.length === 1 ? '' : 's'} ·{' '}
              {captains.length > 0
                ? `captain ${captains.join(', ')}`
                : <span className={needsCaptain ? 'to-do' : ''}>no captain yet</span>}
            </span>
          </span>
        </button>
        <MoreMenu
          label={`More for ${team.name}`}
          title={team.name}
          disabled={busy}
          items={[
            { key: 'rename', label: 'Rename', onSelect: () => setRenaming(true) },
            onDelete && { key: 'delete', label: 'Delete team', danger: true, onSelect: onDelete },
          ]}
        />
      </header>
      {renaming && (
        <div className="team-card-rename">
          <TeamNameEditor team={team} onRenamed={() => { setRenaming(false); return onRenamed(); }} />
          <button type="button" className="link" onClick={() => setRenaming(false)}>Close</button>
        </div>
      )}
      {open && (
        <ul>
          {roster.map((m) => {
            const name = nameOf(m.profile_id);
            const captain = m.role === 'captain';
            return (
              <li key={m.profile_id}>
                <span>{name}</span>
                {captain && <span className="captain-tag">Captain</span>}
                <MoreMenu
                  label={`More for ${name}`}
                  title={name}
                  disabled={busy}
                  items={[
                    {
                      key: 'role',
                      label: captain ? 'Take captain away' : 'Make captain',
                      onSelect: () => onSet(team.id, m.profile_id, captain ? 'member' : 'captain'),
                    },
                    signedUp.has(m.profile_id) && {
                      key: 'signup', label: 'Remove sign-up', note: 'Stays on the team',
                      onSelect: () => onRemoveSignup(m.profile_id, name),
                    },
                    {
                      key: 'remove', label: 'Remove from team', danger: true,
                      onSelect: () => onRemove(team.id, m.profile_id),
                    },
                  ]}
                />
              </li>
            );
          })}
          {roster.length === 0 && <li className="muted">Nobody yet.</li>}
        </ul>
      )}
    </article>
  );
}
