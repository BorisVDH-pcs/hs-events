import { useCallback, useEffect, useState } from 'react';
import { playerStats } from '../lib/supabase.js';
import { achievements, fromServer } from '../lib/playerStats.js';
import { freshOnes, historyMark, keep, readKept } from '../lib/achievementNews.js';

/**
 * The achievements this player has just earned, one at a time: { item, next },
 * with `item.after` the nearest one still to earn.
 *
 * Asked for only when an event has finished since the last time: `history`
 * is Game history as Home has it, and achievements come from nothing else.
 */
export default function useAchievementNews({ uid, history }) {
  const [queue, setQueue] = useState([]);
  useEffect(() => setQueue([]), [uid]);

  const mark = Array.isArray(history) ? historyMark(history) : null;
  useEffect(() => {
    if (!uid || mark === null) return undefined;
    const was = readKept(uid);
    if (was?.mark === mark) return undefined;
    let live = true;
    playerStats(uid).then((r) => {
      if (!live) return;
      const { earned, left } = achievements(fromServer(r).player);
      keep(uid, mark, earned);
      const fresh = freshOnes(was, earned);
      if (fresh.length) setQueue(fresh.map((a) => ({ ...a, after: left[0] ?? null })));
    }).catch(() => {}); // asked again on the next visit
    return () => { live = false; };
  }, [uid, mark]);

  const next = useCallback(() => setQueue((q) => q.slice(1)), []);
  const clear = useCallback(() => setQueue([]), []);
  return { item: queue[0] ?? null, next, clear };
}
