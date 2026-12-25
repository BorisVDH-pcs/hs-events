import { useEffect, useState } from 'react';
import { pushState, switchPushOff, switchPushOn, testPush } from '../lib/push.js';

const WORDS = {
  install: (
    <>
      On an iPhone or iPad this works from the app on your Home Screen. In Safari, press Share,
      then <b>Add to Home Screen</b>, and open HS Events from there.
    </>
  ),
  blocked: 'Notifications are blocked for this site. Allow them in your browser or phone settings, then come back here.',
  none: 'This browser cannot show notifications.',
};

/** Notifications on this device: on, off, and a test. A page of My accounts. */
export default function PushSettings({ profileId }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let live = true;
    pushState(profileId).then((s) => { if (live) setState(s); }, () => { if (live) setState('none'); });
    return () => { live = false; };
  }, [profileId]);

  async function run(fn) {
    setBusy(true); setError(null); setNotice(null);
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  return (
    <div className="push-settings">
      <p className="confirm-message">
        A notification on this device for your own events: when the host announces something, when it
        starts, and when time is almost up. Nothing else.
      </p>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      {state === null && <p className="muted">Loading…</p>}
      {WORDS[state] && <p className="muted">{WORDS[state]}</p>}
      {state === 'ready' && (
        <button type="button" disabled={busy} onClick={() => run(async () => setState(await switchPushOn(profileId)))}>
          {busy ? 'Switching on…' : 'Switch on for this device'}
        </button>
      )}
      {state === 'on' && (
        <>
          <p><span className="rsn-ok" aria-hidden="true">✓ </span>On for this device.</p>
          <div className="row">
            <button
              type="button" disabled={busy}
              onClick={() => run(async () => { await testPush(); setNotice('Sent. It should arrive in a few seconds.'); })}
            >
              Send me a test
            </button>
            <button
              type="button" className="ghost" disabled={busy}
              onClick={() => run(async () => { await switchPushOff(); setState('ready'); })}
            >
              Switch off
            </button>
          </div>
        </>
      )}
    </div>
  );
}
