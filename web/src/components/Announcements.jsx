import { useCallback, useEffect, useMemo, useState } from 'react';
import { listAnnouncements } from '../lib/supabase.js';
import { subscribeToGameEvents } from '../lib/gameEvents.js';
import { bannersFor } from '../lib/groupFun.js';
import { livePollMs } from '../lib/liveWatch.js';

const DISMISSED_KEY = 'hs-announcements-dismissed';

function readDismissed() {
  try {
    const saved = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]');
    return new Set(Array.isArray(saved) ? saved : []);
  } catch {
    return new Set();
  }
}

/**
 * What the host just said, across the top of the screen until it is put away.
 *
 * On Home as well as in a game, for every running game the player is in: an
 * announcement is for whoever has the site open, wherever they are on it.
 *
 * The row itself arrives over the game's own channel (lib/gameEvents.js) and
 * is drawn as it lands, so sixty open pages do not all ask the server for it.
 * The list is read once on opening, again when the page comes back into view,
 * and every half minute or so: in a very busy minute the channel can drop rows
 * without saying so (lib/liveWatch.js). That is also when one that was taken
 * down goes away.
 *
 *   games  [{ id, name, endedAt }]
 */
export default function Announcements({ games, showName = false }) {
  const [rows, setRows] = useState([]);
  const [dismissed, setDismissed] = useState(readDismissed);
  // A string, so a fresh array with the same games in it resubscribes nothing.
  const key = games.map((g) => g.id).join(',');

  const load = useCallback(async () => {
    if (!key) { setRows([]); return; }
    // A failed read leaves what was there: the feed has the message too.
    try { setRows(await listAnnouncements(key.split(','))); } catch { /* next look */ }
  }, [key]);

  useEffect(() => {
    load();
    const stops = key.split(',').filter(Boolean).map((id) => subscribeToGameEvents(id, (row) => {
      if (row?.type === 'host_announcement') setRows((r) => [row, ...r.filter((x) => x.id !== row.id)]);
    }));
    const onLook = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onLook);
    const poll = key ? setInterval(onLook, livePollMs()) : null;
    return () => {
      clearInterval(poll);
      stops.forEach((stop) => stop());
      document.removeEventListener('visibilitychange', onLook);
    };
  }, [key, load]);

  const banners = useMemo(() => bannersFor(rows, games, dismissed), [rows, games, dismissed]);
  if (banners.length === 0) return null;

  function dismiss(id) {
    // The last fifty: enough to remember, and it never grows.
    const next = [...dismissed, id].slice(-50);
    setDismissed(new Set(next));
    try { localStorage.setItem(DISMISSED_KEY, JSON.stringify(next)); } catch { /* this visit only */ }
  }

  return (
    <div className="announcements" role="status">
      {banners.map((b) => (
        <div key={b.id} className="announcement">
          <span aria-hidden="true">📣</span>
          <p>
            <span className="announcement-from">
              {showName && b.gameName ? `${b.gameName} · ` : ''}{b.payload?.by_name ?? 'The host'}
            </span>
            {b.payload?.message}
          </p>
          <button type="button" className="ghost" onClick={() => dismiss(b.id)}>
            Got it
          </button>
        </div>
      ))}
    </div>
  );
}
