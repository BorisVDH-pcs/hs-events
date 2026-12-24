import { womCompetitionUrl, womLeftByDelete } from '../../lib/challenge.js';

/**
 * What deleting a challenge does on Wise Old Man, said inside the delete
 * dialog itself.
 *
 * With its code on record, the competition goes too: admin_delete_game sends
 * WOM the delete (20261221130000), and WomDeletions.jsx shows the answer,
 * which arrives after the dialog has closed. Without the code -- a reply that
 * was lost, a competition linked by hand without one -- nothing can be sent,
 * and the dialog says what stays behind on wiseoldman.net.
 */
export default function ChallengeDeleteWarning({ wom }) {
  const left = womLeftByDelete(wom);
  if (!left) return null;

  const link = left.id ? (
    <a href={womCompetitionUrl(left.id)} target="_blank" rel="noreferrer noopener">
      competition {left.id} ↗
    </a>
  ) : null;

  if (left.kind === 'waiting') {
    return (
      <p className="challenge-delete-wom">
        Wise Old Man has been asked for a competition for this event and has not
        answered yet. If it makes one after this event is gone, that competition
        stays on wiseoldman.net and nobody can delete it. Wait for the answer
        first, and the competition is deleted along with the event.
      </p>
    );
  }

  if (left.kind === 'lost') {
    return (
      <p className="challenge-delete-wom">
        Wise Old Man was asked for a competition for this event and its answer
        never arrived. If it made one anyway, that competition stays on
        wiseoldman.net whatever happens here: this site never had its
        verification code.
      </p>
    );
  }

  if (left.kind === 'no-code') {
    return (
      <p className="challenge-delete-wom">
        Its Wise Old Man {link} stays on wiseoldman.net. This site never had its
        verification code, so it cannot ask for it to be deleted.
      </p>
    );
  }

  return (
    <p className="challenge-delete-wom">
      <strong>Its Wise Old Man {link} is deleted too</strong>, standings and
      all, and that cannot be undone either. Wise Old Man is asked as this
      event goes; what it answers shows under <em>Wise Old Man deletes</em>{' '}
      on this page.
    </p>
  );
}
