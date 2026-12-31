import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import part from './components/part.jsx';
import Announcements from './components/Announcements.jsx';
import {
  supabase, isSupabaseConfigured, dinkDemoState, myModeratorModes,
  gameSignupJoin, gameSignupLeave,
} from './lib/supabase.js';
import { useGame } from './hooks/useGame.js';
import { subscribeToGameEvents } from './lib/gameEvents.js';
import Login from './components/Login.jsx';
import { SHOT_LEAD_MS } from './lib/fireEffect.js';
import FireEffect from './components/FireEffect.jsx';
import MoreMenu from './components/MoreMenu.jsx';
import EventSwitcher from './components/EventSwitcher.jsx';
import Icon from './components/Icon.jsx';
import PlayerBar from './components/PlayerBar.jsx';
import Wordmark from './components/Wordmark.jsx';
import { REPO_URL, modeLabel, pageTitle } from './lib/site.js';
import { PlayerViewContext, viewForTarget } from './lib/playerView.js';
import NoTeamWaiting from './components/NoTeamWaiting.jsx';
import { useConfirm } from './components/ConfirmDialog.jsx';
import Home from './components/Home.jsx';
import SideNav from './components/SideNav.jsx';
import WaitingDrops from './components/WaitingDrops.jsx';
import BuyIn from './components/BuyIn.jsx';
import { listGameHistory, listMyGames } from './lib/games.js';
import { announceEntry } from './lib/entries.js';
import { readMuted, writeMuted } from './lib/sound.js';
import { ACTING_ENABLED, setViewOnly, setEvidenceHidden } from './lib/viewOnly.js';
import useAway from './hooks/useAway.js';
import useAchievementNews from './hooks/useAchievementNews.js';
import useEventStart from './hooks/useEventStart.js';
import useUnseenEvents from './hooks/useUnseenEvents.js';
import { refreshPush, switchPushOff } from './lib/push.js';

// Fetched when first needed (components/part.jsx): a player of one event does not
// download the other five kinds of game, nor the organiser's console.
const Admin = part(() => import('./components/Admin.jsx'));
const Guide = part(() => import('./components/Guide.jsx'));
const MyAccount = part(() => import('./components/MyAccount.jsx'));
const DinkDemo = part(() => import('./components/DinkDemo.jsx'));
const Players = part(() => import('./components/players/Players.jsx'));
const Away = part(() => import('./components/fun/Away.jsx'));
const Unlock = part(() => import('./components/fun/Unlock.jsx'));
const EventStart = part(() => import('./components/fun/EventStart.jsx'));
const TileSuggestions = part(() => import('./components/TileSuggestions.jsx'));

const GAME_PARTS = {
  bingo: () => import('./components/bingo/BingoGame.jsx'),
  snakes: () => import('./components/snakes/SnakesGame.jsx'),
  territory: () => import('./components/territory/TerritoryLive.jsx'),
  regions: () => import('./components/regions/RegionsLive.jsx'),
  challenge: () => import('./components/challenge/ChallengeGame.jsx'),
  battleships: () => import('./components/battleships/BattleshipsGame.jsx'),
};
const BingoGame = part(GAME_PARTS.bingo);
const SnakesGame = part(GAME_PARTS.snakes);
const TerritoryLive = part(GAME_PARTS.territory);
const RegionsLive = part(GAME_PARTS.regions);
const ChallengeGame = part(GAME_PARTS.challenge);
const BattleshipsGame = part(GAME_PARTS.battleships);
// A made-up game an organiser tries things in, by mode (lib/practice.js).
const PRACTICE_PARTS = {
  regions: part(() => import('./components/regions/RegionsPractice.jsx')),
  bingo: part(() => import('./components/bingo/BingoPractice.jsx')),
  battleships: part(() => import('./components/battleships/BattleshipsPractice.jsx')),
  snakes: part(() => import('./components/snakes/SnakesPractice.jsx')),
};

// How long a tile that is about to fire is kept for the slip that tells it (fun/TileMoments.jsx).
const LOADED_MS = 5200;

export default function App() {
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);
  const [gameId, setGameId] = useState(null);
  // Every game this player is rostered into. Empty for an admin, and for a
  // signup no captain has picked yet -- both fall back below.
  const [myGames, setMyGames] = useState([]);
  // Game history on Home: everybody's finished events. undefined until it is
  // read, null on a database without game_history() (Home then shows the
  // player's own finished games instead).
  const [history, setHistory] = useState(undefined);
  const [notice, setNotice] = useState(null);
  const [signupBusy, setSignupBusy] = useState(false);
  const [shot, setShot] = useState(null);
  const [loaded, setLoaded] = useState(null); // my team's tile that is about to fire
  const [isAdmin, setIsAdmin] = useState(false);
  // The modes a moderator runs. Empty for a player, and for an admin, whose
  // is_admin already covers every mode.
  const [modModes, setModModes] = useState([]);
  // "View as team": the console's way into a team's player screen, read only
  // unless the organiser chooses to act for the team.
  // { gameId, teamId, teamName, role, acting } while one is open, otherwise null.
  const [viewAs, setViewAs] = useState(null);
  // An organiser who has stepped out of the console into their own game.
  // Not persisted: a reload puts them back in the console, which is the
  // job, and is what an organiser who never touches this still gets.
  const [playing, setPlaying] = useState(false);
  // The mode an organiser is playing a practice game of, or null. The game
  // itself lives in its own screen and is gone when that closes.
  const [practice, setPractice] = useState(null);
  // The View-as bar's secondary buttons, folded behind "More" on a phone.
  const [viewMore, setViewMore] = useState(false);
  // Which board is on screen. The two used to sit side by side, which cost
  // each of them half the page and left the cells too small to read the tile
  // art in. One at a time, full width.
  const [boardTab, setBoardTab] = useState('enemy');
  // On a phone a game is three pages: 'board', 'standings', 'activity'
  // (PlayerBar). A wide screen shows all three at once and ignores it.
  const [view, setView] = useState('board');
  const showTarget = useCallback((id) => setView(viewForTarget(id)), []);
  // Lazily initialised so the stored answer is read once, not on every render.
  const [muted, setMuted] = useState(readMuted);
  // The "Suggest a tile" screen, in place of the board. A screen of its own
  // rather than a popup: the tile form is long, and on a phone a popup that
  // scrolls inside a page that scrolls is two scrollbars to lose a button in.
  const [suggesting, setSuggesting] = useState(false);
  // Above the early returns below, with the rest of the hooks — useConfirm
  // holds state of its own.
  const [confirm, confirmDialog] = useConfirm();
  const guideRef = useRef(null);
  const openGuide = useCallback(() => guideRef.current?.openWelcome(), []);
  const playerView = useMemo(() => ({
    showBoard: () => setView((v) => {
      if (v !== 'board') window.scrollTo({ top: 0 });
      return 'board';
    }),
    openGuide,
  }), [openGuide]);
  useEffect(() => {
    if (!supabase) { setReady(true); return; }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    // Handing setSession a new object only when the session actually changed.
    //
    // supabase-js re-emits SIGNED_IN for the *same* session every few seconds --
    // same access token, same expires_at, a fresh object each time. `session` is
    // a dependency of `load` in useGame, so every one of those rebuilt `load`,
    // which rebuilt the Realtime channel effect keyed on it, which resubscribed,
    // which drew another emit: a loop throttled only by how long ten queries take.
    // Idle, that cost ~19 requests a second per player. Comparing the token and
    // the user id keeps the previous object when nothing moved, so the effects
    // downstream stay still. A real sign-in, sign-out or token refresh changes one
    // of the two and still propagates.
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) =>
      setSession((prev) =>
        prev?.access_token === s?.access_token && prev?.user?.id === s?.user?.id
          ? prev
          : s));
    return () => sub.subscription.unsubscribe();
  }, []);

  // The address behind a player's username is synthetic and must never be shown
  // (see lib/auth.js). The username is already in the session's user metadata —
  // set at sign-up, and by the admin snippet — so no extra query is needed.
  const displayName = session?.user?.user_metadata?.display_name ?? '';

  const uid = session?.user?.id ?? null;

  // My Account, open over whatever is on screen. Not a tab: it belongs to the
  // player rather than to the game they happen to be looking at, and a tab
  // would have to live somewhere different on five different screens.
  const [accountsOpen, setAccountsOpen] = useState(false);

  // Home, and the landing. True on sign-in, always: landing used to depend on
  // a localStorage pick nobody could see, so the same player got a different
  // screen on their phone and their PC. One screen, every time, and the game
  // is a press away from it.
  const [home, setHome] = useState(true);
  // The players, in the place of Home: { id } is one player's page, { id: null }
  // the list of them, null is Home itself. Only read while `home` is true.
  const [players, setPlayers] = useState(null);
  // The Dink demo, also in the place of Home and only read while `home` is true.
  // `dink` is what the server says of it: { allowed, done }, null without one.
  const [demo, setDemo] = useState(false);
  const [dink, setDink] = useState(null);

  // The chosen game, mirrored so the roster refresh can read it without taking
  // it as a dependency -- which would rebuild the refresh on every switch.
  const gameIdRef = useRef(null);
  gameIdRef.current = gameId;
  // Bumped per roster read, so an alt-tab storm cannot let a slow earlier reply
  // land on top of a newer one.
  const gamesSeq = useRef(0);
  // Returning to the tab fires `focus` and `visibilitychange` together, and
  // both need to stay: only `visibilitychange` covers a phone unlocking, only
  // `focus` covers a desktop alt-tab, where the page never became hidden.
  // Collapsing the overlap here is cheaper than dropping either one.
  const gamesAt = useRef(0);

  // Which game to show.
  //
  // Rostered players get their own games, newest first, with their last pick
  // restored. Everyone else -- a fresh signup on no roster anywhere, or an
  // admin with no team of their own -- gets whichever game the admin has
  // flagged `is_featured`, and that fallback is load-bearing twice over:
  //
  //   * an admin has no team, and `gameId` also drives the shot-sound channel
  //     below, which sits outside the isAdmin split on purpose so the organiser
  //     hears cannons land. Filtering it to "my games" would silence them;
  //   * `waitingForTeam` needs a game to be loaded before it will show the
  //     waiting room. With no gameId a fresh signup gets "No game yet. An admin
  //     needs to create one." instead -- true of nobody, and alarming.
  //
  // Falls back to newest-by-created_at when nothing is featured yet, so an
  // admin who has never touched the new toggle sees the same thing as before.
  const loadGames = useCallback(async ({ throttle = false } = {}) => {
    if (!supabase || !uid) return;
    if (throttle && Date.now() - gamesAt.current < 1500) return;
    gamesAt.current = Date.now();
    const seq = ++gamesSeq.current;

    let mine = [];
    try {
      mine = await listMyGames(uid);
    } catch {
      // A failed roster read should not black out the screen. Home draws fine
      // with an empty list -- it says so in words -- which is a better answer
      // than the board this used to fall through to.
      mine = [];
    }
    if (seq !== gamesSeq.current) return;
    setMyGames(mine);

    // NOTHING IS AUTO-SELECTED ANY MORE. This used to pick a game here: a
    // stored localStorage pick, else a ranked mine[0], else the featured game,
    // else the newest game in the whole database -- which meant a player who
    // was in nothing at all was shown a stranger's game, with nothing on
    // screen to say so. Landing is Home now, and a game is something the
    // player chooses off it. The stored pick went with it: it existed only to
    // decide this, and a value written for nobody to read is worse than no
    // value at all.
    //
    // What is still needed is the other half of the old guard: a player whose
    // game has been deleted under them must not be left pointing at it.
    if (gameIdRef.current && !mine.some((g) => g.gameId === gameIdRef.current)) {
      setGameId(null);
      setHome(true);
    }
  }, [uid]);

  useEffect(() => {
    // Signed out, or swapped for another player on a shared phone: drop the
    // previous roster rather than briefly offering it to whoever is next.
    if (!uid) {
      setMyGames([]); setGameId(null); setViewAs(null); setPlaying(false); setHome(true); setPlayers(null); setDemo(false); setDink(null);
      setHistory(undefined);
      return;
    }
    loadGames();
  }, [uid, loadGames]);

  // Read when Home is on screen, and again every time somebody comes back to
  // it -- not inside loadGames, which the waiting room runs every ten seconds
  // and the tab runs on every return. A result only changes when an event
  // ends, and this read works out the standings of every finished event, so
  // it is asked for where it is looked at. The last answer stays on screen
  // while the next one is read, rather than the section blinking out.
  useEffect(() => {
    if (!uid || !home) return undefined;
    let cancelled = false;
    listGameHistory().then((rows) => { if (!cancelled) setHistory(rows); });
    return () => { cancelled = true; };
  }, [uid, home]);

  useEffect(() => {
    if (!uid || demo) return undefined;
    let cancelled = false;
    dinkDemoState().then((d) => { if (!cancelled) setDink(d); }, () => {});
    return () => { cancelled = true; };
  }, [uid, home, demo]);

  // Home's own reload, for when it has just closed an event that ran past its
  // end time (Home.jsx, challenge_tick): the card leaves the lists above and
  // its result joins Game history, so both are read again.
  const refreshHome = useCallback(async () => {
    await loadGames();
    const rows = await listGameHistory();
    setHistory(rows);
  }, [loadGames]);

  // Nothing writes a game_event when a captain adds a player, renames a game or
  // deletes one, so the Realtime subscription never hears about any of it. A
  // player coming back to the tab is the cheap moment to re-check: it catches
  // the game they were just added to, and moves them off one that has been
  // deleted under them.
  useEffect(() => {
    if (!uid) return undefined;
    const recheck = () => { if (!document.hidden) loadGames({ throttle: true }); };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [uid, loadGames]);

  // Whether to offer the console, and for which modes. Cosmetic only — every
  // admin RPC re-checks is_admin() or may_manage_game() server-side, so faking
  // either of these buys nothing.
  useEffect(() => {
    if (!supabase || !session) { setIsAdmin(false); setModModes([]); return; }
    supabase
      .from('profiles')
      .select('is_admin')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(({ data }) => setIsAdmin(Boolean(data?.is_admin)));
    // Fails soft to no modes: a console that cannot read them shows the player
    // screen, which is the safe way round.
    myModeratorModes()
      .then((modes) => setModModes(modes ?? []))
      .catch(() => setModModes([]));
  }, [session]);

  // An organiser is an admin, or a moderator of at least one mode.
  const isOrganiser = isAdmin || modModes.length > 0;

  // An organiser's "View as team", or anybody looking at a finished game from
  // Game history (`spectate`). The server decides which it allows:
  // admin_board_for_team answers an organiser for any of their games and
  // everybody else only once the game is over (20261207190000). Checked here
  // too, so a value left over from an organiser's session can never put a
  // player's screen into it.
  const viewing = Boolean(viewAs) && (isOrganiser || viewAs.spectate === true);
  // Looking at a finished game: read only, no captain's screen, no acting,
  // and a way to flip between the teams rather than back to a console.
  const spectating = viewing && viewAs.spectate === true;
  // A spectator on their own team's board gets their own screen, screenshots
  // and all -- the server hides those from a spectator, and these are theirs.
  const ownBoard = spectating && Boolean(viewAs.myTeamId) && viewAs.teamId === viewAs.myTeamId;
  // An organiser is also a person who plays. Running the bingo should not cost
  // them their own board in the raid, so they can step out of the console into
  // the games they are rostered on -- their own screen, their own team, no
  // view-only guard and no x-act-as-team header, because they are not acting
  // for anyone. Only offered when they are actually on a roster somewhere.
  const canPlay = isOrganiser && myGames.length > 0;
  const playingOwn = canPlay && playing && !viewing;
  // The player screen: for players, for an organiser viewing a team, and for
  // an organiser who has stepped into their own game.
  const playerScreen = !isOrganiser || viewing || playingOwn;
  const atHome = home && !players && !demo;
  // The board itself. `playerScreen` stays a statement about WHO this is --
  // the unseen-event counter in the tab title still wants it while somebody
  // sits on Home, because they are still in the event. This is a statement
  // about WHAT is on screen, and on Home the answer is no board, no waiting
  // countdown and no guide.
  const showBoard = playerScreen && !home && !practice;
  const Practice = practice ? PRACTICE_PARTS[practice] : null;
  // The organiser's console: not Home, and not a player screen. It brings its
  // own sidebar (.console-side), so the rail stands down for it rather than
  // asking which of two sidebars moves you.
  const consoleScreen = isOrganiser && !home && !viewing && !playingOwn && !practice;
  // Where the console puts its event switcher on a phone (AdminNav).
  const [headerSlot, setHeaderSlot] = useState(null);

  // The game on that screen. A team being viewed brings its own; otherwise it
  // is whatever loadGames settled on, which is one of their own games when
  // they are rostered and the featured one when they are not -- so an
  // organiser who plays steps straight into their game, not the featured one.
  const boardGameId = viewing ? viewAs.gameId : gameId;

  // Set while rendering rather than in an effect, so the guard is up before
  // the first click on the screen it protects can land (lib/viewOnly.js).
  // Acting lifts it, and names the team on every request, for that team only.
  const acting = viewing && !spectating && ACTING_ENABLED && viewAs.acting === true;
  setViewOnly(viewing ? viewAs.teamName : null, acting ? viewAs.teamId : null);
  setEvidenceHidden(spectating && !ownBoard);

  const lookingIn = viewing && !ownBoard;
  const game = useGame(boardGameId, session, lookingIn ? viewAs : null);
  // Whose shots are told before they fire, as useGame holds them back: my own team's.
  const shooter = useRef({});
  shooter.current = { teamId: lookingIn ? null : game.myTeamId, tiles: game.tiles, uid };

  // The game the rail offers a way back into. Normally the loaded one. On
  // Home it is usually loaded too -- goHome keeps gameId on purpose -- but on
  // a cold open it is not yet, and the roster row already has the name, so
  // the rail can say which game it means before the board has arrived.
  //
  // BELOW `game`, NOT ABOVE IT. This sat above with the other derived flags,
  // which reads tidily and throws: `game` is a const, so reading it earlier
  // in the same scope is a temporal dead zone error, and minified that is
  // "Cannot access 'V' before initialization" on a player's screen. The other
  // flags up there read state and props only, which is why they are fine
  // where they are and this is not.
  const picked = gameId ? myGames.find((g) => g.gameId === gameId) ?? null : null;
  const inGame = game.game
    ? { name: game.game.name, mode: game.game.mode }
    : picked ? { name: picked.gameName, mode: picked.mode } : null;

  // The game's own screens, fetched while its board is still being read rather
  // than after it. A failure is the screen's to report, when it is opened.
  const partMode = inGame?.mode;
  useEffect(() => { GAME_PARTS[partMode]?.().catch(() => {}); }, [partMode]);

  // Notifications on this device keep working when the browser changes its
  // address for it (lib/push.js). Does nothing where they are off.
  useEffect(() => { if (uid) refreshPush(uid); }, [uid]);

  // A cannon fire is not a private event — every `shot_fired` row is
  // world-readable (see 0039's `events_read` policy), so anyone with the
  // page open, admins and teamless spectators included, should hear it the
  // moment it lands rather than only the team that pulled the trigger.
  useEffect(() => {
    if (!supabase || !boardGameId) return undefined;
    // Shares one channel with useGame and useGameStats -- see lib/gameEvents.js.
    const timers = new Set();
    const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); };
    const stop = subscribeToGameEvents(boardGameId, (row) => {
      if (row.type !== 'shot_fired') return;
      const fire = () => setShot({ nonce: row.id, result: row.payload?.result });
      const { teamId, tiles: board, uid: me } = shooter.current;
      if (!teamId || row.team_id !== teamId) { fire(); return; }
      // My own team's: its tile is told first, while the fuse burns.
      const tile = board.find((t) => t.id === row.payload?.tile_id);
      if (tile) {
        setLoaded({ id: row.id, tile, mine: row.payload?.by === me });
        later(() => setLoaded((l) => (l?.id === row.id ? null : l)), LOADED_MS);
      }
      later(fire, SHOT_LEAD_MS);
    });
    return () => { stop(); timers.forEach(clearTimeout); setLoaded(null); };
  }, [boardGameId]);

  // Signed up, but no captain has picked them yet. Showing the board here would
  // be a game they cannot touch, with the reason buried in a grey clause — so
  // they get a waiting room instead.
  // A challenge is the exception, and the reason the mode is checked here
  // rather than below with the others: nobody is picked for one. Players sign
  // themselves up, a solo event has no teams at all, and the screen that lets
  // them do it is the one this would replace with "please await orders".
  const waitingForTeam =
    playerScreen && !game.loading && Boolean(game.game)
    && game.game.mode !== 'challenge' && !game.myTeamId;

  // Sign-ups are open while the organiser is still making the teams, and shut
  // when the game starts: a board event is played by teams formed before it
  // began, so the button goes rather than staying up for the whole event. An
  // organiser can still add a latecomer by hand, which is their call to make.
  const signupsOpen =
    waitingForTeam && (game.game.status === 'setup' || game.game.status === 'placement');

  // Rostered ahead of time, but nothing to do yet: preparation may not even
  // be open, or it is open but placing the fleet is the captain's job, not
  // this player's. Either way the alternative is a placement screen that
  // says "nothing for you to do", which is the same waiting room by another
  // name — so it gets the waiting room, and stays there until the battle
  // itself opens. Only a captain gets in earlier, to actually place ships.
  const notYetOpen =
    playerScreen && !game.loading && Boolean(game.game) && Boolean(game.myTeamId) &&
    game.game.status !== 'active' && game.game.status !== 'finished' &&
    game.myRole !== 'captain';
  const waitingScreen = waitingForTeam || notYetOpen;

  // A challenge waits in the same room as the others now, but draws itself:
  // the entrant count, the metric and the account it signs up with all come
  // from the challenge RPCs, which only ChallengeGame calls. What is this
  // file's business is the page behind it, and that is all this flag does --
  // it must not join `waitingScreen`, which also decides who gets a board.
  const challengeWaiting =
    playerScreen && !game.loading && Boolean(game.game)
    && game.game.mode === 'challenge'
    && (game.game.status === 'setup' || game.game.status === 'placement');

  // The tab names the game a player is in, or just the platform. Organisers
  // move between games in the console, so theirs stays on the platform name.
  const titleGame = session && (!isOrganiser || playingOwn) ? game.game?.name ?? null : null;
  // And how much happened while the tab was in the background: "(2) Game".
  // A player's own feed only -- not an organiser looking in on a team.
  const unseen = useUnseenEvents(
    playerScreen && !viewing ? game.events : null,
    !game.loading && Boolean(game.game)
  );
  useEffect(() => {
    const count = unseen > 99 ? '99+' : unseen;
    document.title = `${unseen ? `(${count}) ` : ''}${pageTitle(titleGame)}`;
  }, [titleGame, unseen]);

  // The player's own game, on screen: not Home, nor somebody looking in.
  const ownGame = showBoard && !viewing && !game.loading && Boolean(game.myTeamId);
  // The opening of the event, once, over the player's own game.
  const start = useEventStart({
    game: game.game, enabled: ownGame,
  });

  // What the player missed since they last looked, on Home or back in a game,
  // and then any achievement a finished event earned them.
  const away = useAway({
    uid, home: home && !players, games: myGames, board: ownGame ? game : null, myTeamId: game.myTeamId,
  });
  const unlocked = useAchievementNews({ uid, history });

  // Being added to a team writes no game_event, so the Realtime subscription
  // never fires for it. Poll while waiting so the page lets them in by itself
  // rather than needing to be told to refresh. Must sit above the early returns
  // below — a hook after a conditional return is a hook that sometimes vanishes.
  //
  // The roster read goes with it: a captain may well add this player to an
  // older game rather than the newest one on screen, and refreshing only the
  // game being watched would leave them in the waiting room staring at a game
  // they were never going to be in.
  const refreshRef = useRef(game.refresh);
  refreshRef.current = game.refresh;
  useEffect(() => {
    if (!waitingForTeam) return undefined;
    const id = setInterval(() => {
      refreshRef.current?.();
      loadGames();
    }, 10000);
    return () => clearInterval(id);
  }, [waitingForTeam, loadGames]);

  if (!isSupabaseConfigured) {
    return (
      <main className="app">
        <Wordmark />
        <p className="error">
          Supabase is not configured. Copy <code>.env.example</code> to{' '}
          <code>web/.env</code> and fill in the project URL and anon key.
        </p>
      </main>
    );
  }

  if (!ready) return <main className="app"><p>Loading…</p></main>;
  if (!session) return <main className="app"><Login /></main>;

  /**
   * Put a hand up for the game on screen, or take it down again.
   *
   * Reloads the games list rather than the board. Nothing on the board changes
   * -- a sign-up is not a seat -- but Home's cards and the count on this screen
   * are both read off that list, and the ten-second poll above keeps the count
   * moving while they sit here watching it.
   */
  async function onSignUp(join) {
    if (!game.game) return;
    setSignupBusy(true);
    setNotice(null);
    try {
      if (join) await gameSignupJoin(game.game.id);
      else await gameSignupLeave(game.game.id);
      // The buy-in line above this screen: signed up is in, so it can be paid
      // now, before the game starts (lib/entries.js).
      announceEntry(game.game.id);
      await loadGames();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setSignupBusy(false);
    }
  }

  // Moving to another game. Two pieces of state below are keyed to the board
  // being left, and neither survives the move meaningfully:
  //
  //   shot    -- would fire a cannon and a hit sound for the other game;
  //   notice  -- an error about a game no longer on screen.
  //
  // What a Battleships board holds of its own (the open square, the preview
  // being spent) goes with its component, which is keyed to the game and team.
  //
  // useGame needs no help: `load` is keyed on gameId and the channel cleanup
  // clears its pending reveal timers.
  function switchGame(nextId) {
    if (!nextId) return;
    // A card on Home promises that game, and for an organiser the default
    // screen is the console -- so picking one has to step them into it the
    // way the "Play my game" button does, or the press lands on the console
    // with nothing to say why. Leaving a team's view goes with it: a card is
    // their own screen, not somebody else's.
    setPlaying(true);
    setViewAs(null);
    // Picking the game already loaded still has to leave Home -- that is the
    // commonest press on the screen, somebody going back into the event they
    // were already in.
    if (nextId === gameId) { setPractice(null); setHome(false); setPlayers(null); window.scrollTo({ top: 0 }); return; }
    resetBoardState();
    setGameId(nextId);
    setHome(false); setPlayers(null);
    window.scrollTo({ top: 0 });
  }

  /**
   * Back to Home, from anywhere.
   *
   * The game is left exactly as it was -- `gameId` is not cleared -- so the
   * card for it is still on Home and going back in costs one press and no
   * reload. Only the per-board transients go, because they describe a board
   * nobody is looking at: the same reasoning as a game switch.
   */
  function goHome() {
    resetBoardState();
    setViewAs(null);
    setHome(true);
    setPlayers(null);
    setDemo(false);
    window.scrollTo({ top: 0 });
    // Home is drawn from `myGames`, and the screen being left is exactly where
    // that list goes stale. Signing up for a challenge is ChallengeGame's own
    // call: `run` reloads the event and the game record, neither of which is
    // this list, so the card went on saying "Open to join" until a page reload
    // or an alt-tab -- `recheck` above was the only thing that ever noticed.
    // The board modes never showed the bug because onSignUp reloads the list
    // itself, which is the same fix in the one place it had been needed so far.
    //
    // Deliberately not throttled. A press of Home is somebody asking for this
    // screen, and the sign-up it has to show them may be half a second old.
    loadGames();
  }

  /** A player's page, or with null the list of all of them. `fresh` is an achievement to point out on it. */
  function openPlayers(id = null, fresh = null) {
    resetBoardState();
    setViewAs(null);
    setHome(true);
    setPlayers({ id, fresh });
    setDemo(false);
    window.scrollTo({ top: 0 });
  }

  function openDinkDemo() {
    resetBoardState();
    setViewAs(null);
    setAccountsOpen(false);
    setHome(true);
    setPlayers(null);
    setDemo(true);
    window.scrollTo({ top: 0 });
  }

  // Into a team's screen from the console, and back out. The same per-board
  // state as a game switch is dropped, for the same reasons: none of it
  // belongs to the board being moved to.
  // Always in read only: acting is chosen on the team's screen, every time.
  function enterView(next) {
    resetBoardState();
    setPlaying(false);
    setViewAs({ ...next, acting: false });
    window.scrollTo({ top: 0 });
  }

  /**
   * Into a finished game from Game history, read only: one team's real
   * screen, and the banner to flip to the others. Starts on the player's own
   * team when they played, otherwise on the winner's.
   */
  function spectate(next) {
    resetBoardState();
    setPlaying(true);
    setViewAs({
      gameId: next.gameId, teamId: next.teamId, teamName: next.teamName,
      myTeamId: next.myTeamId ?? null, role: 'member', acting: false, spectate: true,
    });
    setHome(false); setPlayers(null);
    window.scrollTo({ top: 0 });
  }

  function spectateTeam(team) {
    if (!team || team.id === viewAs?.teamId) return;
    resetBoardState();
    setViewAs((v) => (v ? { ...v, teamId: team.id, teamName: team.name } : v));
  }

  async function startActing() {
    if (!(await confirm(
      `Everything you press on ${viewAs.teamName}’s screen will really happen for that team: ` +
        'rolls, claims, shots, uploads and previews. It is recorded and announced under your ' +
        'own name, and it cannot be undone from here.',
      { title: `Act for ${viewAs.teamName}?`, confirmLabel: 'Act for this team', danger: true }
    ))) return;
    setViewAs((v) => (v ? { ...v, acting: true } : v));
  }

  /** Into a practice game from the console. Every other way on leaves it again. */
  function startPractice(mode) {
    resetBoardState();
    setPractice(mode);
    window.scrollTo({ top: 0 });
  }

  function exitView() {
    resetBoardState();
    setViewAs(null);
  }

  function resetBoardState() {
    setShot(null);
    setNotice(null);
    setPractice(null);
    setBoardTab('enemy');
    setView('board');
  }

  const { loading, error, teams, myTeamId, myRole, tiles, myShipCells, myFleet, enemyShots, events, evidence, live } = game;
  // Which game this is. Everything below the waiting room is battleships unless
  // it says otherwise; a bingo hands the whole board area to BingoGame.
  const isBingo = game.game?.mode === 'bingo';
  const isSnakes = game.game?.mode === 'snakes';
  const isTerritory = game.game?.mode === 'territory';
  const isChallenge = game.game?.mode === 'challenge';
  const isRegions = game.game?.mode === 'regions';
  // Everything written for battleships alone: its board, its slots.
  const isBattleships = Boolean(game.game)
    && !isBingo && !isSnakes && !isTerritory && !isChallenge && !isRegions;
  const guideMode = game.game?.mode ?? 'battleships';
  // Matches the column's own default, set to 3 by migration 0031. It was 2
  // here long after the database moved, which is the kind of disagreement that
  // stays invisible until the one game whose column is somehow null renders a
  // board with a slot missing.
  const maxActive = game.game?.max_active_tiles ?? 3;
  const isActive = game.game?.status === 'active';
  const isFinished = game.game?.status === 'finished';
  const myTeam = teams.find((t) => t.id === myTeamId) ?? null;
  const playMine = () => { resetBoardState(); setPlaying((v) => !v); window.scrollTo({ top: 0 }); };
  const openConsole = () => {
    resetBoardState(); setPlaying(false); setViewAs(null); setHome(false); setPlayers(null); window.scrollTo({ top: 0 });
  };
  // The next person to sign in on this device must not get this one's
  // notifications. Two seconds at most: signing out works without a connection.
  const signOut = async () => {
    await Promise.race([switchPushOff().catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
    await supabase.auth.signOut();
  };
  const toggleSound = () => { const next = !muted; setMuted(next); writeMuted(next); };

  // The phone's pages. Standings and a feed exist once a game has started.
  const hasGame = Boolean(practice) || (Boolean(inGame) && (!isOrganiser || canPlay || viewing));
  const hasViews = Boolean(practice) || (hasGame && (isActive || isFinished) && !waitingForTeam);
  const openView = (next) => {
    if (home) switchGame(gameId);
    setSuggesting(false);
    setView(next);
    window.scrollTo({ top: 0 });
  };

  // Whose announcements to show: on Home every event this player is in that is
  // not over, in a game that game's own.
  const announceGames = practice ? [] : home
    ? myGames.filter((g) => g.status !== 'finished' && (g.teamId || g.joined))
      .map((g) => ({ id: g.gameId, name: g.gameName }))
    : game.game ? [{ id: game.game.id, name: game.game.name, endedAt: game.game.ended_at }] : [];

  return (
    <main
      className={`app game-app${!home && (waitingScreen || challengeWaiting) ? ' waiting-app' : ''}`}
      data-view={(showBoard || practice) && hasViews ? view : undefined}
    >
      <header className={`top console-top${consoleScreen ? '' : ' player-top'}`} id="app-header">
        {/* The wordmark is the way home, which is the web's own convention and
            costs no chrome. A real button, not a clickable <h1>, so it is
            reachable by keyboard and announced as what it is -- and never on
            Home itself, where it would lead nowhere.

            The subtitle still follows the game on screen; the console is every
            game, and Home is none of them. */}
        {atHome ? (
          <Wordmark mode={null} />
        ) : (
          <button type="button" className="home-link" onClick={goHome} aria-label="Home">
            <Wordmark mode={practice ?? (showBoard ? game.game?.mode ?? null : null)} />
          </button>
        )}
        {/* THE GAME PICKER HAS MOVED. It used to live here as a <select>, and
            its job is Home's now, where there is room to say which game is
            running, which is finished, and which is an invitation rather than
            a game at all. What is left here is the name of the game you are
            in, and the one thing a header has to be able to shout. */}
        {(!isOrganiser || playingOwn) && !home && !practice && game.game && (
          <p className="status header-status">
            <strong>{game.game.name}</strong>
            {myTeamId && (spectating && !ownBoard
              // Looking in from Game history: it is not their team.
              ? ` — looking at ${teams.find((t) => t.id === myTeamId)?.name}`
              : ` — you play for ${teams.find((t) => t.id === myTeamId)?.name}`
            )}
            {/* Only when something is wrong. A board that is working says so by
                working, and a permanent green "live" badge is a light nobody
                reads until the day it matters — by which time it has been
                furniture for a week. */}
            {live === 'offline' && (
              <span className="live-warning" role="status">
                ⚠ Reconnecting — the board may be out of date
              </span>
            )}
          </p>
        )}
        {consoleScreen ? (
          <div className="console-slot" key="console" ref={setHeaderSlot} />
        ) : (
          <div className="console-slot" key="player">
            {practice ? (
              <p className="event-here">Practice game</p>
            ) : viewing ? (
              // A team's screen, opened from the console or Game history: the
              // banner on it has the way out and the other teams.
              <p className="event-here">{game.game?.name}</p>
            ) : (
              <EventSwitcher
                games={myGames.map((g) => ({ id: g.gameId, name: g.gameName, mode: g.mode, status: g.status }))}
                game={home || !game.game ? null : game.game}
                sub={[modeLabel(game.game?.mode), myTeam?.name].filter(Boolean).join(' · ')}
                onOpenGame={(g) => switchGame(g.id)}
                onAllGames={goHome}
              />
            )}
          </div>
        )}
        <div className="console-who">
          {consoleScreen && canPlay && (
            <button className="ghost console-wide" onClick={playMine}>Play my game</button>
          )}
          {/* Where the rail is not: it has Home on it. */}
          {!consoleScreen && !atHome && (
            <button className="ghost player-wide player-home" onClick={goHome}>Home</button>
          )}
          {!consoleScreen && !players && (
            <button className="ghost player-wide player-home" onClick={() => openPlayers()}>Players</button>
          )}
          {!consoleScreen && (playingOwn || practice) && !home && (
            <button className="ghost player-wide player-home" onClick={practice ? openConsole : playMine}>Back to the console</button>
          )}
          {showBoard && (
            <button className="ghost player-wide" onClick={openGuide}>How to Play</button>
          )}
          <MoreMenu
            className="ghost console-account"
            label="Your menu"
            title={displayName || 'Signed in'}
            items={[
              !atHome && { key: 'home', label: 'Home', onSelect: goHome },
              { key: 'players', label: 'Players', onSelect: () => openPlayers() },
              showBoard && { key: 'guide', label: 'How to Play', onSelect: openGuide },
              consoleScreen && canPlay && { key: 'play', label: 'Play my game', onSelect: playMine },
              // A team's screen has its own way back, on its banner.
              isOrganiser && !consoleScreen && !viewing && {
                key: 'console', label: 'Organiser console', onSelect: openConsole,
              },
              // Players only: an organiser adds to the catalogue directly, and
              // reviews these in the console's Suggestions pane.
              !isOrganiser && !home && {
                key: 'suggest', label: suggesting ? 'Back to the game' : 'Suggest a tile',
                onSelect: () => setSuggesting((on) => !on),
              },
              { key: 'accounts', label: 'My accounts', onSelect: () => setAccountsOpen(true) },
              { key: 'push', label: 'Notifications', onSelect: () => setAccountsOpen('push') },
              { key: 'sound', label: muted ? 'Turn sound on' : 'Turn sound off', onSelect: toggleSound },
              { key: 'out', label: 'Sign out', onSelect: signOut },
            ]}
          >
            <Icon name="account" size={20} />
            <span className={consoleScreen ? 'console-wide' : 'player-wide'}>{displayName || 'Signed in'}</span>
          </MoreMenu>
        </div>
      </header>

      {accountsOpen && (
        <Suspense fallback={null}>
          <MyAccount
            profileId={uid}
            page={accountsOpen === 'push' ? 'push' : undefined}
            onDemo={dink?.allowed && !(home && demo) ? openDinkDemo : null}
            onClose={() => setAccountsOpen(false)}
          />
        </Suspense>
      )}

      {/* Above everything, on Home and in a game alike. Not over the console:
          that is where they are written. */}
      {!consoleScreen && <Announcements games={announceGames} showName={home} />}

      {/* The rail and everything it points at, in one wrapper so the two can
          be a grid on a wide screen. Below 1100px the wrapper is
          `display: contents` and the page is exactly what it was. */}
      <PlayerViewContext.Provider value={playerView}>
      <div className="app-split">
      {!consoleScreen && (
        <SideNav
          atHome={atHome}
          atPlayers={home && Boolean(players)}
          onPlayers={() => openPlayers()}
          gameName={practice ? 'Practice game' : inGame?.name ?? null}
          gameMode={practice ?? inGame?.mode ?? null}
          onHome={goHome}
          // From Home, into the game. From the game, it is already the page
          // you are on, so it does what pressing the current item anywhere
          // does: takes you to the top of it.
          onGame={() => (home ? switchGame(gameId) : window.scrollTo({ top: 0 }))}
          onAccounts={() => setAccountsOpen(true)}
          onConsole={openConsole}
          isOrganiser={isOrganiser}
        />
      )}
      <div className="app-body">

      {away.recap && (
        <Suspense fallback={null}>
          <Away
            key={away.recap.gameId} recap={away.recap} onClose={away.close}
            onOpen={() => { const id = away.recap.gameId; away.close(); switchGame(id); }}
          />
        </Suspense>
      )}
      {home && !away.recap && !accountsOpen && unlocked.item && (
        <Suspense fallback={null}>
          <Unlock
            key={unlocked.item.key} item={unlocked.item} onDone={unlocked.next}
            onOpen={() => { const { key } = unlocked.item; unlocked.clear(); openPlayers(uid, key); }}
          />
        </Suspense>
      )}

      {home && players && (
        <Suspense fallback={<p className="muted">Loading…</p>}>
          <Players id={players.id} meId={uid} onOpen={(id) => openPlayers(id)} fresh={players.fresh} />
        </Suspense>
      )}

      {home && demo && (
        <Suspense fallback={<p className="muted">Loading…</p>}>
          <DinkDemo
            uid={uid} isOrganiser={isOrganiser} isAdmin={isAdmin}
            onAccounts={() => setAccountsOpen(true)} accountsOpen={Boolean(accountsOpen)}
          />
        </Suspense>
      )}

      {atHome && (
        <Home
          games={myGames}
          history={history}
          onPick={switchGame}
          onSpectate={spectate}
          displayName={displayName}
          onOpenAccounts={() => setAccountsOpen(true)}
          accountsOpen={Boolean(accountsOpen)}
          onRefresh={refreshHome}
          onDinkDemo={dink?.allowed && (!dink.done || isOrganiser) ? openDinkDemo : null}
          dinkDemoDone={dink?.done === true}
        />
      )}

      {showBoard && (
        <Suspense fallback={null}>
        <Guide
          ref={guideRef}
          // Re-mounted per mode, so a game switch never shows the other's steps.
          key={guideMode}
          mode={guideMode}
          // The countdown screen has no board to point at: show every step.
          waiting={waitingScreen || challengeWaiting}
          // Not over an organiser looking in: How to Play is one press away.
          // Nor over a game that has ended: its result is what they came for.
          autoShow={!start.show && !viewing && !loading && Boolean(game.game) && !waitingScreen
            && !challengeWaiting && game.game.status !== 'finished'}
          onTabNeed={setBoardTab}
          onTargetNeed={showTarget}
          // So the guide states this game's rules rather than the ones that
          // were true when it was written.
          maxActive={maxActive}
          threshold={game.game?.region_threshold ?? 50}
          passive={game.game?.region_passive}
          status={game.game?.status}
        />
        </Suspense>
      )}

      {/* An admin has no team, so the player view would show them an empty
          board and a lock-in button that cannot work. They get the organiser's
          console instead -- and from it, any team's own screen, read only
          ("View as team"). The console stays mounted while one is open, only
          hidden, so coming back finds it on the game and pane it was left on. */}
      {isOrganiser && (
        <div hidden={viewing || playingOwn || home || Boolean(practice)}>
          <Suspense fallback={<p className="muted">Loading the console…</p>}>
            <Admin onViewAs={enterView} onPractice={startPractice} onDinkDemo={dink?.allowed ? openDinkDemo : null} isAdmin={isAdmin} modes={modModes} headerSlot={headerSlot} />
          </Suspense>
        </div>
      )}

      {/* Outside the admin/player split on purpose: an admin has no team but
          still has the page open, and should hear a shot land same as
          anyone else. */}
      <FireEffect shot={shot} muted={muted} />

      {!home && !isOrganiser && suggesting && (
        <Suspense fallback={<p className="muted">Loading…</p>}><TileSuggestions onClose={() => setSuggesting(false)} /></Suspense>
      )}

      {practice && !home && (
        <Suspense fallback={<p>Loading game…</p>}>
          <Practice onLeave={openConsole} muted={muted} boardTab={boardTab} onBoardTab={setBoardTab} />
        </Suspense>
      )}

      {/* Hidden, not unmounted, while suggesting: the game hooks above keep
          running either way, and the board should be exactly where it was —
          same tab, same open tile — when the player comes back to it. Only a
          real player can be suggesting; an organiser viewing a team has no
          button for it, so `suggesting` never hides their view. */}
      {showBoard && <div hidden={!isOrganiser && suggesting} className={`game-body${start.landing ? ' just-started' : ''}`}>
      {start.show && (
        <Suspense fallback={null}>
          <EventStart
            game={game.game} teams={teams} myTeamId={myTeamId} uid={uid}
            countdown={start.countdown} onDone={start.done}
          />
        </Suspense>
      )}
      {loading && <p>Loading game…</p>}
      {error && <p className="error">{error}</p>}
      {notice && <p className="error">{notice}</p>}

      {!loading && !game.game && <p>No game yet. An organiser needs to create one.</p>}

      {/* The buy-in, for every mode and every phase, above whatever the game
          is showing. Draws nothing for an event without one. Not while an
          organiser looks in as a team: it would be their own buy-in, not the
          team's. Keyed on the game so a switch never shows the last one's.
          Above the waiting room too, so it is paid at sign-up, not at the
          start. */}
      {game.game && !viewing && (
        <BuyIn
          key={game.game.id}
          gameId={game.game.id}
          profileId={session?.user?.id ?? null}
          status={game.game.status}
        />
      )}

      {waitingScreen && (
        <NoTeamWaiting
          gameName={game.game?.name}
          mode={game.game?.mode}
          startsAt={game.game?.starts_at}
          assigned={notYetOpen}
          teamName={myTeam?.name}
          signupsOpen={signupsOpen}
          // `picked` is the same row Home's card was drawn from. A rostered
          // game carries no sign-up row, which is right: this screen only shows
          // while they are not on a team.
          signedUp={picked?.joined === true}
          signups={picked?.signups ?? 0}
          signupBusy={signupBusy}
          onSignUp={() => onSignUp(true)}
          onLeave={() => onSignUp(false)}
        />
      )}

      {/* A drop Dink sent that two of the team's tiles want, waiting for the
          team to choose (supabase/migrations/20261121120100_plugin_drops.sql, 6c).
          Hidden while nothing waits, and on a database without the plugin. */}
      {game.game && !waitingScreen && (isBingo || isRegions) && isActive && myTeamId && (
        <WaitingDrops gameId={game.game.id} events={events} onHandedIn={game.refresh} />
      )}

      <Suspense fallback={<p>Loading game…</p>}>
      {game.game && !waitingScreen && isBingo && (
        <BingoGame
          game={game.game}
          teams={teams}
          myTeamId={myTeamId}
          myRole={myRole}
          tiles={tiles}
          standings={game.standings}
          events={events}
          evidence={evidence}
          onRefresh={game.refresh}
        />
      )}

      {game.game && !waitingScreen && isSnakes && (
        <SnakesGame
          game={game.game}
          teams={teams}
          myTeamId={myTeamId}
          myRole={myRole}
          tiles={tiles}
          standings={game.standings}
          jumps={game.jumps}
          events={events}
          evidence={evidence}
          onRefresh={game.refresh}
        />
      )}

      {game.game && !waitingScreen && isTerritory && (
        <TerritoryLive
          game={game.game}
          teams={teams}
          myTeamId={myTeamId}
          myRole={myRole}
          tiles={tiles}
          territory={game.territory}
          events={events}
          evidence={evidence}
          onRefresh={game.refresh}
        />
      )}

      {game.game && !waitingScreen && isRegions && (
        <RegionsLive
          game={game.game}
          teams={teams}
          myTeamId={myTeamId}
          myRole={myRole}
          tiles={tiles}
          regions={game.regions}
          standings={game.standings}
          events={events}
          evidence={evidence}
          onRefresh={game.refresh}
        />
      )}

      {game.game && !waitingScreen && isChallenge && (
        <ChallengeGame
          game={game.game}
          teams={teams}
          events={events}
          profileId={session?.user?.id ?? null}
          onRefresh={game.refresh}
          // The sign-up card's way into My accounts: the moment a player
          // discovers the hiscores are not finding them is the moment they
          // want to fix the name for good, not just for this event.
          onOpenAccounts={() => setAccountsOpen(true)}
        />
      )}

      {game.game && !waitingScreen && isBattleships && (
        <BattleshipsGame
          // Another game or another team is another board: nothing pressed on
          // this one, nor an error about it, belongs there.
          key={`${boardGameId}:${myTeamId}`}
          game={game.game}
          teams={teams}
          myTeamId={myTeamId}
          myRole={myRole}
          tiles={tiles}
          myShipCells={myShipCells}
          myFleet={myFleet}
          enemyShots={enemyShots}
          events={events}
          evidence={evidence}
          onRefresh={game.refresh}
          muted={muted}
          moments={!viewing}
          theirs={spectating && !ownBoard}
          boardTab={boardTab}
          onBoardTab={setBoardTab}
          loaded={loaded}
          onLoadedSeen={lookingIn ? undefined : () => setLoaded(null)}
        />
      )}
      </Suspense>
      {game.game && !waitingScreen && (
        <footer className="player-credits">
          <span>
            High Society platform created by{' '}
            <span className="credit-creator">BludgenMaker</span>{' '}
            and{' '}
            <span className="credit-creator">Soft Papi</span>
          </span>
          <a className="credit-star" href={REPO_URL} target="_blank" rel="noreferrer">
            <span aria-hidden="true">★</span>
            Star on GitHub
          </a>
        </footer>
      )}
      {/* Last, so it can ride along the bottom of the window (styles.css). */}
      {/* On a phone it is one line -- who, read only or acting, More, Back --
          with the other buttons behind More, so it does not cover a third of
          the screen it is there to show (styles.css, .view-as-banner). */}
      {spectating && (
        <div className="view-as-banner spectate" role="status">
          <p className="view-as-text">
            <span aria-hidden="true">👁 </span>
            <span className="view-as-long">
              {ownBoard ? 'Your team, ' : null}<b>{viewAs.teamName}</b>{ownBoard ? '' : '’s board'} · the game is over, nothing here can change.
            </span>
            <span className="view-as-short">
              <b>{viewAs.teamName}</b> · read only
            </span>
          </p>
          <div className="view-as-actions">
            {/* Every team in the game, the one on screen included, so the
                list says how many there are; two teams is one button. */}
            {game.teams.length === 2 ? (
              <button
                className="ghost"
                onClick={() => spectateTeam(game.teams.find((t) => t.id !== viewAs.teamId))}
              >
                <span className="view-as-long">
                  See {game.teams.find((t) => t.id !== viewAs.teamId)?.name ?? 'the other team'}
                </span>
                <span className="view-as-short">Other team</span>
              </button>
            ) : game.teams.length > 2 ? (
              <select
                className="view-as-teams"
                aria-label="Team on screen"
                value={viewAs.teamId}
                onChange={(e) => spectateTeam(game.teams.find((t) => t.id === e.target.value))}
              >
                {game.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            ) : null}
            <button className="primary" onClick={goHome}>
              <span className="view-as-long">Back to Home</span>
              <span className="view-as-short">Back</span>
            </button>
          </div>
        </div>
      )}
      {viewing && !spectating && (
        <div
          className={`view-as-banner${acting ? ' acting' : ''}${viewMore ? ' more-open' : ''}`}
          role="status"
        >
          <p className="view-as-text">
            {acting ? (
              <>
                <span aria-hidden="true">⚠ </span>
                <span className="view-as-long">
                  Acting for <b>{viewAs.teamName}</b> as {viewAs.role === 'captain' ? 'their captain' : 'a player'}.
                  {' '}Everything you press here really happens, under your name.
                </span>
                <span className="view-as-short">
                  Acting for <b>{viewAs.teamName}</b> — presses are real
                </span>
              </>
            ) : (
              <>
                <span aria-hidden="true">👁 </span>
                <span className="view-as-long">
                  Viewing <b>{viewAs.teamName}</b>’s screen as {viewAs.role === 'captain' ? 'their captain' : 'a player'}.
                  {' '}Read only: nothing you press here changes the game.
                </span>
                <span className="view-as-short">
                  <b>{viewAs.teamName}</b> as {viewAs.role === 'captain' ? 'captain' : 'player'} · read only
                </span>
              </>
            )}
            {live === 'offline' && <span className="live-warning"> ⚠ Reconnecting</span>}
          </p>
          <div className="view-as-actions">
            <div className="view-as-secondary">
              <button
                className="ghost"
                onClick={() => setViewAs((v) => ({ ...v, role: v.role === 'captain' ? 'member' : 'captain' }))}
              >
                {viewAs.role === 'captain' ? 'See it as a player' : 'See it as the captain'}
              </button>
              {ACTING_ENABLED && (acting ? (
                <button className="ghost" onClick={() => setViewAs((v) => ({ ...v, acting: false }))}>
                  Stop acting
                </button>
              ) : (
                <button className="danger" onClick={startActing}>Act for {viewAs.teamName}</button>
              ))}
            </div>
            <button
              className="ghost view-as-more"
              aria-expanded={viewMore}
              onClick={() => setViewMore((open) => !open)}
            >
              {viewMore ? 'Less' : 'More'}
            </button>
            <button className="primary" onClick={() => { setViewMore(false); exitView(); }}>
              <span className="view-as-long">Back to the console</span>
              <span className="view-as-short">Back</span>
            </button>
          </div>
        </div>
      )}
      </div>}

      {/* Last in the tree and fixed-position, so it sits over whichever view is
          on screen — the admin console included. */}
      </div>
      </div>
      </PlayerViewContext.Provider>

      {!consoleScreen && (
        <PlayerBar
          on={home ? (players ? 'players' : demo ? null : 'home') : suggesting ? null : view}
          hasGame={hasGame}
          hasViews={hasViews}
          boardLabel={isChallenge ? 'Event' : 'Board'}
          onHome={goHome}
          onPlayers={() => openPlayers()}
          onView={openView}
        />
      )}

      {confirmDialog}
    </main>
  );
}
