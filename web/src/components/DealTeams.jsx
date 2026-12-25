/**
 * Configure -> Teams: put everybody who signed up on a team in one press
 * (admin_deal_signups). Even in numbers and random in who; an
 * organiser can still move people by hand.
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

  const again = movable > 0 && teams.length > 1;
  if (teams.length === 0 || (waiting === 0 && !again)) return null;

  return (
    <div className="row">
      {waiting > 0 && (
        <button disabled={busy} onClick={() => onDeal(false)}>
          Deal {people(waiting)} over {teams.length} team{teams.length === 1 ? '' : 's'}
        </button>
      )}
      {again && (
        <button
          className="ghost" disabled={busy}
          onClick={async () => {
            if (!(await confirm(
              `${people(movable)} who signed up come off their team and are dealt again at random. `
              + 'Captains stay, and so does anybody who never signed up.',
              { title: 'Deal the teams again?', confirmLabel: 'Deal again', danger: true },
            ))) return;
            onDeal(true);
          }}
        >
          Deal everyone again
        </button>
      )}
    </div>
  );
}
