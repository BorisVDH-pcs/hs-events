import { useEffect, useState } from 'react';
import { CHECK_AGAIN_MS, CHECK_EVERY_MS, newerVersion } from '../lib/version.js';

/**
 * "New version, tap to refresh", at the bottom of whatever is on screen.
 *
 * Asked now and then, and on coming back to the page (lib/version.js). It
 * never refreshes by itself, and "Later" puts it away for an hour.
 */
const LATER_MS = 60 * 60 * 1000;

export default function NewVersion() {
  const [there, setThere] = useState(false);
  const [until, setUntil] = useState(0);

  useEffect(() => {
    if (there) return undefined;
    let last = Date.now();
    let gone = false;
    const look = async () => {
      if (document.hidden) return;
      last = Date.now();
      if (await newerVersion() && !gone) setThere(true);
    };
    const back = () => { if (Date.now() - last > CHECK_AGAIN_MS) look(); };
    const timer = setInterval(look, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
    };
  }, [there]);

  useEffect(() => {
    if (!until) return undefined;
    const timer = setTimeout(() => setUntil(0), until - Date.now());
    return () => clearTimeout(timer);
  }, [until]);

  if (!there || until) return null;
  return (
    <div className="new-version" role="status">
      <button type="button" onClick={() => window.location.reload()}>New version, tap to refresh</button>
      <button type="button" className="ghost" onClick={() => setUntil(Date.now() + LATER_MS)}>Later</button>
    </div>
  );
}
