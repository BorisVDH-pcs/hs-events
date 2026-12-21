import { useState } from 'react';
import { womCompetitionUrl, womLeftByDelete } from '../../lib/challenge.js';

/**
 * What deleting a challenge leaves on Wise Old Man, said inside the delete
 * dialog itself.
 *
 * Deleting an event here sends nothing to WOM, and the verification code is
 * deleted with the event -- WOM issues it once, so after that nobody can
 * delete the competition. docs/challenge-mode.md has always said "delete it on
 * WOM first"; until this, nothing on the screen did, and the dialog talked
 * about tiles.
 *
 * The code stays behind a click, as on the Track pane (ChallengeWom.jsx): it is
 * fetched only when asked for, and never sits in a payload nobody wanted.
 */
export default function ChallengeDeleteWarning({ wom, onReveal }) {
  const [code, setCode] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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
        stays on wiseoldman.net and nobody can delete it. Waiting for the answer
        first keeps that choice open.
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
        verification code, so it could not have deleted it anyway.
      </p>
    );
  }

  const reveal = async () => {
    setLoading(true);
    setError('');
    try {
      setCode((await onReveal()) ?? '');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="challenge-delete-wom">
      <p>
        <strong>Its Wise Old Man {link} stays on wiseoldman.net.</strong>{' '}
        Deleting this event deletes the only copy of the competition&apos;s
        verification code, and Wise Old Man will not issue another. If the
        competition should go too, delete it there first, with this code.
      </p>
      <div className="challenge-wom-secret">
        <span className="challenge-figure-label">Verification code</span>
        {code === null ? (
          <div className="challenge-wom-secret-body">
            <span className="challenge-wom-dots" aria-hidden="true">••••••••••••</span>
            <button type="button" className="ghost" disabled={loading} onClick={reveal}>
              {loading ? 'Fetching…' : 'Show it'}
            </button>
          </div>
        ) : (
          <div className="challenge-wom-secret-body">
            <code>{code || 'none on record'}</code>
          </div>
        )}
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
