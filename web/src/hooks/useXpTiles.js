import { useCallback, useEffect, useRef, useState } from 'react';
import { useGameServer } from '../lib/gameServer.js';

const POLL_MS = 60_000;
// While my team is being read: seconds for a few accounts, some minutes for thirty.
const WAIT_MS = 5_000;

/**
 * My team's counting tiles (regions_xp), or null. While the game is `live`, read every minute the
 * page is in view, when it comes back into view, and when `feedKey` moves (a
 * region was opened). Returns { xp, updateTeam }.
 */
export default function useXpTiles(gameId, active, live, feedKey) {
  const { regionsXp, regionsXpUpdateTeam } = useGameServer();
  const [xp, setXp] = useState(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const next = await regionsXp(gameId);
      if (mine === seq.current) setXp(next);
    } catch { /* what is on screen stays until the next read */ }
  }, [gameId, regionsXp]);

  const asking = xp?.team?.asking > 0;
  useEffect(() => { if (active) load(); }, [active, load, feedKey]);
  useEffect(() => {
    if (!active || !live) return undefined;
    const look = () => { if (!document.hidden) load(); };
    const id = setInterval(look, asking ? WAIT_MS : POLL_MS);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', look); };
  }, [active, live, load, asking]);

  const updateTeam = useCallback(async () => {
    const n = await regionsXpUpdateTeam(gameId);
    await load();
    return n;
  }, [gameId, load, regionsXpUpdateTeam]);

  return { xp: active ? xp : null, updateTeam };
}
