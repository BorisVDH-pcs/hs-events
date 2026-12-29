/**
 * What happens to a database request that gets no answer at all.
 *
 * Browsers say so in words of their own ("TypeError: Load failed" on an
 * iPhone, "Failed to fetch" elsewhere), and those used to reach the screen as
 * they were. It is mostly a moment without a connection: a phone wakes the
 * page before its network is back, and every screen reloads right then.
 *
 * READING is tried again, quietly, until it works. The screen keeps what it
 * had, no caller sees an error, and after a few seconds without a connection
 * components/NoConnection.jsx says so at the bottom of the page.
 *
 * CHANGING something is never sent twice from here: no answer does not mean it
 * did not arrive. It comes back as a plain sentence instead.
 *
 * An answer that says no is an answer, and passes through untouched.
 */

export const NOT_SURE = 'No connection, so this may not have been saved. '
  + 'Check whether it was before you try again.';

// supabase-js sends every rpc() as a POST, so the address does not say whether
// it only reads. These do: each is a function that changes nothing. A new one
// that is left out is not tried again, which is the safe way to forget.
// (admin_wom_deletions also files the answers that came in from Wise Old Man
// meanwhile. Asking it twice files nothing twice.)
export const READS = new Set([
  'admin_board_for_team', 'admin_buyins', 'admin_challenge_entries', 'admin_challenge_wom',
  'admin_client_errors', 'admin_evidence_checks', 'admin_evidence_sources',
  'admin_game_readiness', 'admin_game_signups', 'admin_library_drop_from',
  'admin_list_account_deletions', 'admin_list_board_presets', 'admin_list_evidence',
  'admin_list_library', 'admin_list_moderators', 'admin_list_password_resets',
  'admin_list_pet_jars', 'admin_list_pet_trades', 'admin_list_ship_cells',
  'admin_list_tile_submissions', 'admin_list_tiles', 'admin_list_webhooks',
  'admin_old_files', 'admin_profile_accounts', 'admin_region_wom', 'admin_same_pictures',
  'admin_storage_usage', 'admin_tile_progress', 'admin_tile_worths', 'admin_tiles_drop_from',
  'admin_wom_deletions', 'admin_xp_tiles', 'bingo_standings', 'board_for_me', 'board_if_new', 'buyin_due', 'buyin_mine',
  'challenge_list', 'challenge_mine', 'challenge_my_accounts', 'challenge_standings',
  'challenge_wom_competition', 'evidence_sources', 'game_awards', 'game_history',
  'game_signup_list', 'my_accounts', 'my_moderator_modes', 'my_tile_submissions', 'player_stats',
  'plugin_token_list', 'regions_replay', 'regions_standings', 'snakes_standings',
  'territory_standings', 'tile_name_status', 'waiting_drops',
]);

export function isRead(url, method = 'GET') {
  const { pathname } = new URL(url);
  // Asking for the addresses of screenshots, which are made afresh each time.
  if (method === 'POST' && pathname.startsWith('/storage/v1/object/sign/')) return true;
  if (!pathname.startsWith('/rest/v1/')) return false;
  if (method === 'GET' || method === 'HEAD') return true;
  const rpc = /^\/rest\/v1\/rpc\/(\w+)$/.exec(pathname);
  return method === 'POST' && Boolean(rpc) && READS.has(rpc[1]);
}

// Quick at first, for the phone that is only just awake; then slower, and not
// in step with everybody else's page when it is the site that is away.
const PAUSES = [400, 1000, 2000, 4000, 8000];
const LONGEST = 15000;
export const pauseBefore = (n, random = Math.random) =>
  (PAUSES[n] ?? LONGEST) * (0.8 + random() * 0.4);
// Said after this many tries in a row: about four seconds.
const SAY_AFTER = 3;

// ---- whether to say there is no connection ----

let down = false;
const listeners = new Set();
const setDown = (v) => { if (v !== down) { down = v; listeners.forEach((l) => l()); } };
export const connectionDown = () => down;
export function onConnection(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Waits `ms`, or until the network or the page comes back. A page nobody is
 * looking at waits until somebody does. Says whether something came back.
 */
export function pause(ms, win = globalThis.window) {
  return new Promise((resolve) => {
    const doc = win?.document;
    let timer;
    let slept = false;
    const done = (e) => {
      if (doc?.hidden) { slept = true; return; }
      clearTimeout(timer);
      win?.removeEventListener('online', done);
      doc?.removeEventListener('visibilitychange', done);
      resolve(slept || Boolean(e));
    };
    timer = setTimeout(() => done(), ms);
    win?.addEventListener('online', done);
    doc?.addEventListener('visibilitychange', done);
  });
}

// The whole answer, not just its first line: a phone that goes to sleep
// half-way loses the rest, and that is no answer either.
async function whole(res) {
  const body = await res.arrayBuffer();
  const empty = res.status === 204 || res.status === 304;
  return new Response(empty ? null : body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

const say = (message, status) => new Response(JSON.stringify({ message }), {
  status, headers: { 'Content-Type': 'application/json' },
});

/** Who a request is from: the user id in its token, or null. */
export function userOf(authorization) {
  try {
    const part = authorization.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part)).sub ?? null;
  } catch {
    return null;
  }
}

/**
 * fetch() for the database, as above. `currentToken` gives the token of
 * whoever is signed in now, null for nobody, undefined when that is not known:
 * a page that slept for an hour holds one that has run out.
 */
export function keepTrying(fetchIt, { wait = pause, currentToken = async () => undefined } = {}) {
  // Screens go on asking while the connection is away. The same question
  // waits together, so that coming back is one request and not forty.
  const waiting = new Map();

  const retry = async (url, init) => {
    const headers = new Headers(init.headers);
    const from = userOf(headers.get('authorization') ?? '');
    for (let n = 0, tries = 1; ; n += 1, tries += 1) {
      // Only just back: quick again, as for the first try.
      if (await wait(pauseBefore(n))) n = 0;
      if (from) {
        const token = await currentToken();
        // Signed out, or somebody else by now: this question is nobody's.
        if (token === null || (token && userOf(token) !== from)) return say('Signed out.', 401);
        if (token) headers.set('authorization', `Bearer ${token}`);
      }
      try {
        const res = await whole(await fetchIt(url, { ...init, headers }));
        setDown(false);
        return res;
      } catch {
        if (tries >= SAY_AFTER) setDown(true);
      }
    }
  };

  return async (url, init = {}) => {
    const method = (init.method ?? 'GET').toUpperCase();
    if (!isRead(url, method)) {
      const change = new URL(url).pathname.startsWith('/rest/v1/');
      try {
        const res = await fetchIt(url, init);
        setDown(false);
        return res;
      } catch (err) {
        // Sign-in and uploads have their own words for it (auth.js, sendOnce.js).
        if (!change) throw err;
        return say(NOT_SURE, 504);
      }
    }
    try {
      const res = await whole(await fetchIt(url, init));
      setDown(false);
      return res;
    } catch {
      const key = JSON.stringify([method, url, init.body ?? null, [...new Headers(init.headers)]]);
      let one = waiting.get(key);
      if (!one) {
        one = retry(url, init).finally(() => waiting.delete(key));
        waiting.set(key, one);
      }
      return (await one).clone();
    }
  };
}
