import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { subscribeToGameEvents } from '../lib/gameEvents.js';
import { createRefreshGate } from '../lib/refreshGate.js';
import { livePollMs } from '../lib/liveWatch.js';
import { REVEAL_DELAY_MS, SHOT_LEAD_MS } from '../lib/fireEffect.js';
import { NO_COPY, applyBoard } from '../lib/boardDelta.js';

const BLANK = {
  loading: true,
  error: null,
  game: null,
  teams: [],
  myTeamId: null,
  myRole: null,     // 'captain' lets this player place the team's fleet
  tiles: [],        // tiles_for_me: name is null until my team claims it
  myShipCells: [],  // my own placement (RLS hides the enemy's)
  myFleet: [],      // ship_status for my fleet only
  enemyShots: [],   // fired claims by the other team, onto my board
  events: [],
  scores: [],       // team_scores: derived totals for BOTH teams, no free text
  evidence: [],     // my_evidence: my team's uploads, keyed to claims
  standings: [],    // bingo_standings / snakes_standings: every team, best first
  jumps: [],        // snakes: [{ from, to }] -- the snakes on the board
  territory: null,  // territory_state: who holds what, captures, attacks, bonuses
  regions: null,    // regions_state: my team's regions, picks and tile points
};

/** What the screens read, from one board as the server sends it. */
function boardState(board) {
  const teams = board.teams ?? [];
  const memberships = board.memberships ?? [];
  const myTeamId =
    teams.find((t) => memberships.some((m) => m.team_id === t.id))?.id ?? null;
  return {
    loading: false,
    error: null,
    game: board.game ?? null,
    teams,
    myTeamId,
    // Captains may place their own fleet — place_fleet() has always allowed it.
    myRole: memberships.find((m) => m.team_id === myTeamId)?.role ?? null,
    tiles: board.tiles ?? [],
    myShipCells: board.myShipCells ?? [],
    myFleet: board.myFleet ?? [],
    enemyShots: board.enemyShots ?? [],
    events: board.events ?? [],
    scores: board.scores ?? [],
    evidence: board.evidence ?? [],
    standings: board.standings ?? [],
    jumps: board.jumps ?? [],
    territory: board.territory ?? null,
    regions: board.regions ?? null,
  };
}

/**
 * Loads everything the board needs for one game and keeps it live.
 *
 * Realtime on `game_events` is the trigger to refetch: every meaningful change
 * (claim, shot, sinking, win) writes an event, so one subscription covers the
 * whole game. That replaces the Apps Script's 120-second polling loop.
 */
export function useGame(gameId, session, viewAs = null) {
  const [state, setState] = useState(BLANK);
  // Whether the board on screen is still hearing about the game.
  //
  //   'connecting' — opening, or reopening after a drop. Says nothing yet.
  //   'live'       — subscribed; every change arrives as it happens.
  //   'offline'    — the channel failed. The board is as stale as the last
  //                  successful load, and the poll below is all that moves it.
  const [live, setLive] = useState('connecting');

  // Bumped on every load. A switch fires a second load while the first is still
  // in flight, and the two can come back in either order -- on a phone on event
  // wifi, routinely the wrong one. Without this, a slow reply for the game just
  // left repaints its tiles over the game now on screen, and `loading` goes
  // false, so it looks settled and correct.
  const loadSeq = useRef(0);
  // The game currently being shown, as opposed to the one a given `load` call
  // closed over. `refresh` is handed out to callers -- onClaim awaits it after
  // claimTile resolves -- so a call started before a switch can still be in
  // flight after it, holding the previous gameId. The sequence number alone
  // does not catch that: the stale call bumps it too, then passes its own
  // check and paints the game just left over the one now on screen.
  const shownId = useRef(gameId);
  shownId.current = gameId;

  const uid = session?.user?.id ?? null;
  // "View as team": an organiser reading one team's board. Plain values, not
  // the object, for the same reason `uid` is -- `load` must not be rebuilt by
  // a caller handing over a fresh object with the same contents.
  const viewTeamId = viewAs?.teamId ?? null;
  const viewRole = viewAs?.role ?? 'member';
  // The team on screen, for the same reason as shownId: a reply for the team
  // just left must not paint over the one now being viewed.
  const shownTeam = useRef(viewTeamId);
  shownTeam.current = viewTeamId;

  // The board as last received, with its fingerprints (lib/boardDelta.js), and
  // whose board it is: another game, team, role or player starts from nothing.
  const copy = useRef({ of: null, copy: NO_COPY });

  const load = useCallback(async () => {
    if (!supabase || !gameId || !uid) return;
    const seq = ++loadSeq.current;
    const of = [gameId, uid, viewTeamId, viewRole].join(' ');
    const base = copy.current.of === of ? copy.current.copy : NO_COPY;
    try {
      // One request for the whole board, where this used to make ten: three to
      // work out which team the player is on, five for the board, then evidence
      // and the enemy's shots. Every open board repeated the set on every event.
      //
      // board_for_me is `security invoker`, so each table it reads is still
      // filtered by exactly the RLS policies these queries passed through when
      // they were separate requests -- the function cannot widen what a player
      // sees. tiles_for_me, team_scores and my_evidence are called inside it as
      // the `security definer` functions they already were.
      //
      // admin_board_for_team answers the same object for a team an organiser
      // names, with that team as the only membership -- so everything below
      // reads it exactly as it reads a player's own board.
      //
      // board_if_new calls whichever of the two applies, and leaves out what
      // this page already has. Most polls come back all but empty.
      const { data, error } = await supabase.rpc('board_if_new', {
        p_game_id: gameId,
        p_have: base.have,
        ...(viewTeamId ? { p_team_id: viewTeamId, p_role: viewRole } : {}),
      });
      if (error) throw new Error(error.message);
      if (seq !== loadSeq.current || gameId !== shownId.current || viewTeamId !== shownTeam.current) return;
      const next = applyBoard(base, data);
      copy.current = { of, copy: next };
      // Nothing new, and it is on screen already: no need to draw it again.
      if (next === base) {
        setState((s) => (s.loading || s.error ? boardState(next.board) : s));
        return;
      }
      setState(boardState(next.board));
    } catch (err) {
      if (seq !== loadSeq.current || gameId !== shownId.current || viewTeamId !== shownTeam.current) return;
      setState((s) => ({ ...s, loading: false, error: err.message }));
    }
    // Keyed on the user id rather than the session object. The board needs only
    // who the player is -- the server reads auth.uid() for itself now -- and a
    // plain string cannot churn the way a re-emitted session object can.
  }, [gameId, uid, viewTeamId, viewRole]);

  // Clear the board the moment the game changes, ahead of the refetch.
  //
  // `load` is async and only calls setState when it returns, so without this
  // the previous game's tiles stay on screen -- with `loading` false -- under
  // the new game's name. That is not just untidy: the squares are live, and a
  // click landing in that window would call claimTile() with a tile id from
  // the game the player just left, spending an active slot over there.
  //
  // Keyed on gameId alone, so `refresh` after a claim still updates in place
  // rather than flashing the board empty on every action.
  //
  // Switching which team is being viewed is the same kind of move: another
  // team's board, and a click in the gap would act on the one just left.
  const firstLoad = useRef(true);
  useEffect(() => {
    if (firstLoad.current) { firstLoad.current = false; return; }
    setState(BLANK);
  }, [gameId, viewTeamId]);

  useEffect(() => {
    load();
  }, [load]);

  // One subscription for the whole game.
  //
  // `shot_fired` is held back by REVEAL_DELAY_MS so the tile flip and the
  // activity-log line land at the same instant FireEffect.jsx starts the
  // hit/miss sound — after the cannon gif finishes and its post-gif pause,
  // not while the gif is still playing.
  // Every other event type (claims, sinkings, wins…) has no animation to
  // wait on, so it refetches immediately.
  //
  // The status callback is the difference between a live board and one that
  // has quietly stopped being live. Everything on this page arrives through
  // this one channel, so when it drops the board keeps showing the last state
  // it saw — correct-looking, wrong, and with nothing on screen to say so. A
  // player on event wifi loses this socket routinely; before, the only way
  // back was knowing to reload a page that looked fine.
  //
  // SUBSCRIBED refetches rather than merely clearing the flag: a reconnect
  // means the gap is over, not that nothing happened during it, and every
  // event that fired while the socket was down was missed for good. That also
  // covers the first connect, at the cost of one extra load on mount.
  //
  // CLOSED is deliberately not treated as a fault. It arrives once per mount
  // under StrictMode and again on every teardown, so reading it as "offline"
  // would light the warning during an ordinary game switch.
  //
  // Reloads go through a gate (lib/refreshGate.js): rows that land together
  // cost this page one load, and the pages watching one game do not all load
  // in the same instant -- after a row, or after a server blip reconnects
  // them all at once. A player's own action does not wait for it: onClaim
  // and the uploads call `refresh` directly.
  //
  // A shot of my own team has its tile told first (SHOT_LEAD_MS), so it is held
  // back that much longer. The other rows of a shot (the evidence, the slot it
  // frees) would give the result away while the fuse burns, so nothing reloads
  // until the shot is told. One hold at a time: in a stream of shots the board
  // still moves on after each.
  const firing = useRef(null); // the team whose shots are told first
  firing.current = viewTeamId ? null : state.myTeamId;
  const heldUntil = useRef(0);
  useEffect(() => {
    if (!supabase || !gameId) return undefined;
    heldUntil.current = 0;
    // Guards the callback against a reply arriving after this effect has been
    // torn down — a game switch tears the old channel down while its own
    // status events are still in flight.
    let current = true;
    const gate = createRefreshGate(() => {
      const left = heldUntil.current - Date.now();
      if (left <= 0) return load();
      gate.request(left);
      return undefined;
    });
    setLive('connecting');
    const unsubscribe = subscribeToGameEvents(
      gameId,
      (row) => {
        if (row?.type !== 'shot_fired') { gate.request(); return; }
        const delay = REVEAL_DELAY_MS + (row.team_id === firing.current ? SHOT_LEAD_MS : 0);
        if (Date.now() >= heldUntil.current) heldUntil.current = Date.now() + delay;
        gate.request(delay);
      },
      (status) => {
        if (!current) return;
        if (status === 'SUBSCRIBED') { setLive('live'); gate.request(); }
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setLive('offline');
      }
    );
    return () => {
      current = false;
      unsubscribe();
      gate.close();
    };
  }, [gameId, load]);

  // Coming back to the tab refetches the game, the way App already refetches
  // the roster. Between them these cover the two ways a board goes stale
  // without the socket ever reporting an error: a phone that slept through a
  // shot, and a laptop lid closed over one.
  //
  // Throttled on the same 1.5s as the roster's own recheck, because returning
  // to a tab fires `focus` and `visibilitychange` together and both have to
  // stay — only one covers a phone unlocking, only the other a desktop
  // alt-tab.
  const recheckAt = useRef(0);
  useEffect(() => {
    if (!gameId) return undefined;
    const recheck = () => {
      if (document.hidden) return;
      if (Date.now() - recheckAt.current < 1500) return;
      recheckAt.current = Date.now();
      load();
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [gameId, load]);

  // A poll under the socket: every 15 seconds while it is down, and every 30 to
  // 40 while it is up.
  //
  // The second one is for a fault the socket cannot report. Realtime has a cap
  // on messages a second, averaged over about a minute, and above it the rows
  // are dropped while the channel goes on saying SUBSCRIBED -- see
  // lib/liveWatch.js. A busy last hour with the whole clan watching is exactly
  // when that happens. It costs the server two loads a second for sixty pages.
  // Not for a finished game, and not while nobody is looking: coming back to
  // the tab reloads anyway.
  const finished = state.game?.status === 'finished';
  useEffect(() => {
    if (!gameId || (live === 'live' && finished)) return undefined;
    const id = live === 'live'
      ? setInterval(() => { if (!document.hidden) load(); }, livePollMs())
      : setInterval(load, 15000);
    return () => clearInterval(id);
  }, [gameId, live, load, finished]);

  return { ...state, live, refresh: load };
}
