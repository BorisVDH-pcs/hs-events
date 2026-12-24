/**
 * Configure -> Teams: put everybody who signed up on a team in one press
 * (admin_deal_signups). Even in numbers and random in who; the Roster below is
 * where an organiser then moves people by hand.
 *
 * Nothing to show once the game has started, or while nobody has signed up.
 */
export default function DealTeams({ game, teams, members, signups, busy, confirm, onDeal }) {
  if (!['setup', 'placement'].includes(game.status) || signups.length === 0) return null;
  const waiting = signups.filter((s) => !s.rostered).length;
  // Whom dealing again would move: signed up, on a team, and not its captain.
  const signedUp = new Set(signups.map((s) => s.profile_id));
  const teamIds = new Set(teams.map((t) => t.id));
  const movable = members.filter((m) => teamIds.has(m.team_id) && m.role !== 'captain'
    && signedUp.has(m.profile_id)).length;
  const people = (n) => `${n} player${n === 1 ? '' : 's'}`;

  return (
    <section className="card">
      <h2>Fair teams</h2>
      <p className="muted">
        Deals the sign-ups over the teams at random, so every team ends up about the same size.
        It looks at numbers, not at how strong anybody is. You can still move people by hand below.
      </p>
      {teams.length === 0 ? <p className="muted">Add a team first.</p> : (
        <div className="row">
          <button disabled={busy || waiting === 0} onClick={() => onDeal(false)}>
            {waiting === 0 ? 'Everybody is placed' : `Deal ${people(waiting)} over ${teams.length} team${teams.length === 1 ? '' : 's'}`}
          </button>
          {movable > 0 && teams.length > 1 && (
            <button
              className="ghost" disabled={busy}
              onClick={async () => {
                if (!(await confirm(
                  `${people(movable)} who signed up come off their team and are dealt again. `
                  + 'Captains stay, and so does anybody who never signed up.',
                  { title: 'Deal the teams again?', confirmLabel: 'Deal again', danger: true },
                ))) return;
                onDeal(true);
              }}
            >
              Deal again
            </button>
          )}
        </div>
      )}
    </section>
  );
}
