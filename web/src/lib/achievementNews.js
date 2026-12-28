// Which achievements this player has earned since this device last looked
// (hooks/useAchievementNews.js). None is stored on the server: they follow from
// the finished events (playerStats.js), so what was seen is kept here.

/** At most this many at a time: a first look back is not a queue of ten. */
const MOST = 3;

/**
 * `was` is what was kept, or null on a device that never looked: then nothing
 * is news, however much the player has earned before.
 */
export const freshOnes = (was, earned) => (was
  ? earned.filter((a) => !was.keys.includes(a.key)).slice(-MOST) : []);

/** Changes when an event has finished, which is the only time one can be earned. */
export const historyMark = (history) => `${history.length}:${history[0]?.gameId ?? ''}`;

const KEY = (uid) => `hs-events:achievements:${uid}`;

export function readKept(uid) {
  try {
    const s = JSON.parse(localStorage.getItem(KEY(uid)) ?? 'null');
    return Array.isArray(s?.keys) ? s : null;
  } catch { return null; }
}
export function keep(uid, mark, earned) {
  try { localStorage.setItem(KEY(uid), JSON.stringify({ mark, keys: earned.map((a) => a.key) })); } catch { /* storage is off */ }
}
