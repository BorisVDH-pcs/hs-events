import { useId, useState } from 'react';
import { womLabel } from '../../lib/challenge.js';
import ChallengeRsnField from './ChallengeRsnField.jsx';

/**
 * Who is playing: one line, with the rest folded behind it.
 *
 * WHY FOLDED. This box used to lay everything out at once -- the account
 * picker, "Not the right name?", Save my name, and in an all-accounts event
 * the list of accounts being counted -- for a question almost nobody needs to
 * answer twice. Most of the week a player only wants to see which name they
 * are on. So that is the line, and pressing it opens the rest.
 *
 * A PROBLEM IS NEVER FOLDED AWAY. A name Wise Old Man never found, or one it
 * has not taken yet, scores nothing for a week while looking fine, and the
 * player has to see that while there is time to fix it. So any of those says
 * so in red on the line itself, and the box starts open.
 *
 * Nothing to open -- the event is over and it is not an all-accounts event --
 * and the line is plain text rather than a button that does nothing.
 */
export default function ChallengeWho({
  entry, team = null, canRename = false, countedAccounts = [],
  accounts, rsn, onRsn, freeform, onFreeform, onOpenAccounts, busy, onSaveName,
}) {
  const broken = countedAccounts.filter((a) => a.wom_found === false || !a.wom_added).length;
  const problem = entry.wom_found === false
    ? 'Not found on the hiscores — check the spelling'
    : entry.wom_added === false
      ? 'Not on Wise Old Man yet — tried again every minute'
      : broken > 0
        ? `${broken === 1 ? 'One account is' : `${broken} accounts are`} not being counted`
        : null;

  const hasMore = canRename || countedAccounts.length > 0 || Boolean(problem);
  const [open, setOpen] = useState(Boolean(problem));
  const panelId = useId();

  const sub = problem
    ?? (countedAccounts.length > 0
      ? `Counting ${countedAccounts.length} account${countedAccounts.length === 1 ? '' : 's'}`
      : canRename ? 'Switch account' : null);

  const head = (
    <>
      <span className="who-avatar" aria-hidden="true">
        {(entry.rsn ?? '?').trim().charAt(0).toUpperCase() || '?'}
      </span>
      <span className="who-text">
        <span className="who-label">Playing as</span>
        <span className="who-name">{entry.rsn || 'No RuneScape name yet'}</span>
        {sub && <span className={`who-sub${problem ? ' problem' : ''}`}>{sub}</span>}
      </span>
      {/* Team, checked, changed-by-an-organiser: facts that belong to the
          name, so they sit on its line rather than under the fold. */}
      <span className="entry-tags who-tags">
        {team && <span className="entry-tag">{team.name}</span>}
        {entry.verified && <span className="entry-tag ok">Checked</span>}
        {entry.altered && !entry.verified && (
          <span className="entry-tag warn">Number changed by an organiser</span>
        )}
      </span>
      {hasMore && <span className="who-chevron" aria-hidden="true">›</span>}
    </>
  );

  return (
    <section className={`entry-box who-box${open ? ' open' : ''}${problem ? ' problem' : ''}`}>
      {hasMore ? (
        <button
          type="button"
          className="who-head"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
        >
          {head}
        </button>
      ) : (
        <div className="who-head">{head}</div>
      )}

      {hasMore && open && (
        <div className="who-panel" id={panelId}>
          {/* Being on this ranking and being on WOM's competition are two
              different things, and the worse of the two problems is the one
              that looks fine: WOM takes any name of the right shape and
              invents a player for it, so a typo is accepted and then scores
              nothing for a week. */}
          {entry.wom_found === false && (
            <p className="error">
              Wise Old Man has <strong>{entry.rsn}</strong> on the competition,
              but has never found that name on the hiscores — so it is being
              counted as zero. Either it is spelled differently in game, or the
              account is too new to be ranked. Correct it below and it will be
              swapped over.
            </p>
          )}
          {entry.wom_added === false && (
            <p className="error">
              Wise Old Man has not taken {entry.rsn} yet, so nothing is being
              counted for you. It is tried again every minute.
            </p>
          )}

          {/* A name can be corrected for as long as the event runs, because a
              wrong one is the usual reason WOM has not taken it, and nobody
              should have to sit out a week over a typo. */}
          {canRename && (
            <div className="entry-name">
              {/* Wrapped, because ChallengeRsnField returns a fragment -- its
                  select and its "Not the right name?" hint are two siblings,
                  and a flex row here laid them out side by side. */}
              <div className="entry-name-field">
                <ChallengeRsnField
                  accounts={accounts}
                  value={rsn}
                  onChange={onRsn}
                  disabled={busy}
                  freeform={freeform}
                  onFreeform={onFreeform}
                  onOpenAccounts={onOpenAccounts}
                />
              </div>
              <button
                className="ghost"
                disabled={busy || !rsn.trim() || rsn.trim() === entry.rsn}
                onClick={() => onSaveName(rsn.trim())}
              >
                Save my name
              </button>
            </div>
          )}

          {/* In an all-accounts event the entry's one name is not the whole
              story, so the accounts actually behind the figure are listed with
              what WOM made of each. The partly-broken case is the point: a
              player with three accounts and one typo is still scoring, and a
              single banner over the lot would say nothing is wrong. */}
          {countedAccounts.length > 0 && (
            <>
              <p className="who-counting">Accounts counted</p>
              <ul className="rsn-list">
                {countedAccounts.map((a) => (
                  <li key={a.rsn} className="rsn-row">
                    <div className="rsn-name">
                      <strong>{a.rsn}</strong>
                      <span className="muted"> · {womLabel(a.wom_gained)}</span>
                    </div>
                    {a.wom_found === false && (
                      <p className="error">
                        Never found on the hiscores — this one is counting as zero.
                      </p>
                    )}
                    {!a.wom_added && (
                      <p className="error">
                        Wise Old Man has not taken this name yet. It is tried again every minute.
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
