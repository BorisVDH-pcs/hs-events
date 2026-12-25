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
        Wise Old Man has not answered about this event’s competition yet. Wait for
        that first, or it may stay on wiseoldman.net for good.
      </p>
    );
  }

  if (left.kind === 'lost') {
    return (
      <p className="challenge-delete-wom">
        Wise Old Man may have made a competition for this event. If so, it stays on
        wiseoldman.net: this site never got its code.
      </p>
    );
  }

  if (left.kind === 'no-code') {
    return (
      <p className="challenge-delete-wom">
        Its Wise Old Man {link} stays on wiseoldman.net. This site never got its code.
      </p>
    );
  }

  return (
    <p className="challenge-delete-wom">
      <strong>Its Wise Old Man {link} is deleted too</strong>. The answer shows under <em>Wise Old Man deletes</em>.
    </p>
  );
}
