import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import part from './components/part.jsx';
import Announcements from './components/Announcements.jsx';
import Awards from './components/Awards.jsx';
import NextMove from './components/NextMove.jsx';
import {
  supabase, isSupabaseConfigured, claimTile, spendPetJar, myModeratorModes,
  gameSignupJoin, gameSignupLeave,
} from './lib/supabase.js';
import { useGame } from './hooks/useGame.js';
import { subscribeToGameEvents } from './lib/gameEvents.js';
import { coordLabel, fromPosition } from './lib/board.js';
import Login from './components/Login.jsx';
import FireEffect from './components/FireEffect.jsx';
import EventFeed from './components/EventFeed.jsx';
import StartTimeBadge from './components/StartTimeBadge.jsx';
import MoreMenu from './components/MoreMenu.jsx';
import EventSwitcher from './components/EventSwitcher.jsx';
import Icon from './components/Icon.jsx';
import PlayerBar from './components/PlayerBar.jsx';
import TeamNameEditor from './components/TeamNameEditor.jsx';
import Wordmark from './components/Wordmark.jsx';
import { REPO_URL, modeLabel, pageTitle } from './lib/site.js';
import { PlayerViewContext, viewForTarget } from './lib/playerView.js';
import EvidencePanel from './components/EvidencePanel.jsx';
import BoardLegend from './components/BoardLegend.jsx';
import NoTeamWaiting from './components/NoTeamWaiting.jsx';
import { useConfirm } from './components/ConfirmDialog.jsx';
import Home from './components/Home.jsx';
import SideNav from './components/SideNav.jsx';
import WaitingDrops from './components/WaitingDrops.jsx';
import BuyIn from './components/BuyIn.jsx';
import { listGameHistory, listMyGames } from './lib/games.js';
import { announceEntry } from './lib/entries.js';
import { readMuted, writeMuted } from './lib/sound.js';
import { REVEAL_DELAY_MS, SHOT_RESULT_DURATION_MS } from './lib/fireEffect.js';
import { tileProgressText } from './lib/tileProgress.js';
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
  battleships: () => import('./components/battleshipsParts.js'),
};
const BingoGame = part(GAME_PARTS.bingo);
const SnakesGame = part(GAME_PARTS.snakes);
const TerritoryLive = part(GAME_PARTS.territory);
const RegionsLive = part(GAME_PARTS.regions);
const ChallengeGame = part(GAME_PARTS.challenge);
// A made-up game an organiser tries things in, by mode (lib/practice.js).
const PRACTICE_PARTS = { regions: part(() => import('./components/regions/RegionsPractice.jsx')) };
const EnemyGrid = part(GAME_PARTS.battleships, 'EnemyGrid');
const Sinkings = part(GAME_PARTS.battleships, 'Sinkings');
const MyFleet = part(GAME_PARTS.battleships, 'MyFleet');
const ActiveTiles = part(GAME_PARTS.battleships, 'ActiveTiles');
const CaptainPlacement = part(GAME_PARTS.battleships, 'CaptainPlacement');
const PetJar = part(GAME_PARTS.battleships, 'PetJar');
const StatsPanel = part(GAME_PARTS.battleships, 'StatsPanel');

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
  const [shotResult, setShotResult] = useState(null);
  const [busyTileId, setBusyTileId] = useState(null);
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
  // A locked-in square the team has pressed to re-read its evidence. Held as an
  // id rather than the row, so it survives a refresh of the tile list.
  const [openTileId, setOpenTileId] = useState(null);
  // Spending a pet-jar preview: the board becomes the picker, so the mode and
  // its result live here rather than inside the card that starts it.
  const [petPick, setPetPick] = useState(false);
  const [petPreview, setPetPreview] = useState(null);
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
  const resultRevealTimerRef = useRef(null);
  const resultHideTimerRef = useRef(null);

  useEffect(() => () => {
    clearTimeout(resultRevealTimerRef.current);
    clearTimeout(resultHideTimerRef.current);
  }, []);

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
      setMyGames([]); setGameId(null); setViewAs(null); setPlaying(false); setHome(true); setPlayers(null);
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

  const game = useGame(boardGameId, session, viewing && !ownBoard ? viewAs : null);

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
    return subscribeToGameEvents(boardGameId, (row) => {
      if (row.type !== 'shot_fired') return;
      setShot({ nonce: Date.now(), result: row.payload?.result });
    });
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

  async function onClaim(tile) {
    // A grid cell is a small target, especially on a phone, and locking a tile
    // in is not free: it takes one of the team's active slots until the tile is
    // fired. Firing already confirms in ActiveTiles; locking in should too.
    const { row, col } = fromPosition(tile.position);
    if (!(await confirm(
      `Lock in ${coordLabel(row, col)}? It takes one of your active slots.`,
      { title: `Lock in ${coordLabel(row, col)}`, confirmLabel: 'Lock it in' }
    ))) return;

    setBusyTileId(tile.id);
    setNotice(null);
    try {
      await claimTile(tile.id);
      await game.refresh();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusyTileId(null);
    }
  }

  /**
   * Spend one pet-jar preview on the square just pressed.
   *
   * Asked for first, because a preview is earned one screenshot at a time and
   * the board is a hundred small targets — a mis-press used to spend a charge
   * on a square nobody chose, with nothing to undo it. The coordinate is in
   * the question so the answer is against the square the player meant.
   */
  async function onPetPick(tile) {
    const { row, col } = fromPosition(tile.position);
    const label = coordLabel(row, col);
    if (!(await confirm(
      `Spend a preview on ${label}? It shows the task, not whether a ship is there.`,
      { title: `Preview ${label}`, confirmLabel: 'Spend it' }
    ))) return;

    setBusyTileId(tile.id);
    setNotice(null);
    try {
      const result = await spendPetJar(tile.id);
      setPetPreview({ ...result, coord: label });
      setPetPick(false);
      await game.refresh();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusyTileId(null);
    }
  }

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

  // Moving to another game. Four pieces of state below are keyed to the board
  // being left, and none of them survive the move meaningfully:
  //
  //   shot        -- would fire a cannon and a hit sound for the other game;
  //   openTileId  -- a tile id from the old board, so the evidence panel would
  //                  open on a square that is not there;
  //   busyTileId  -- leaves a square spinning forever, nothing will clear it;
  //   notice      -- an error about a game no longer on screen.
  //
  // petPick/petPreview go the same way: the picking mode would be armed over
  // another game's board, and the preview names a tile that is not on it.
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
    clearTimeout(resultRevealTimerRef.current);
    clearTimeout(resultHideTimerRef.current);
    setShot(null);
    setShotResult(null);
    setOpenTileId(null);
    setBusyTileId(null);
    setNotice(null);
    setPetPick(false);
    setPetPreview(null);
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
  // A parked tile is active but holds no slot: an organiser revoked the
  // submission that finished it, so the claim and its evidence survive and the
  // team has to lock it in again. Counting it here would say a team of three
  // was full when the database would happily give them a fourth.
  const activeCount = tiles.filter(
    (t) => t.claim_status === 'active' && !t.paused,
  ).length;
  const isActive = game.game?.status === 'active';
  // The database enum still calls this phase `placement`; the players call it
  // preparation. Renaming the value itself would break every guard that
  // compares against the string, so the rename is in the words, not the schema.
  const isPreparation = game.game?.status === 'placement';
  const isFinished = game.game?.status === 'finished';
  const canClaim = isActive && Boolean(myTeamId) && activeCount < maxActive;
  // PROTOTYPE: the short form of NextMove's title, for the tab-row label —
  // same three states, same wording, kept in sync with components/NextMove.jsx
  // by hand since the inline spot only ever wants the title, never the eyebrow
  // or the longer detail sentence.
  const nextMoveTitle = activeCount >= maxActive
    ? 'Finish an active tile'
    : activeCount > 0
      ? 'Continue an active tile, or claim another'
      : 'Claim a square in enemy waters';
  const myTeam = teams.find((t) => t.id === myTeamId) ?? null;
  // Derived rather than trusted: the last charge can be spent in another tab,
  // or the game can finish, while the mode is armed. Reading it from the count
  // means the board cannot be left offering a preview there is nothing to pay
  // for, without a second effect to switch it off.
  const petPicking = petPick && !isFinished && (myTeam?.pet_jar_count ?? 0) > 0;
  // Re-read from `tiles` so the panel's counts follow a refresh rather than
  // freezing at whatever they were when the square was pressed.
  const openTile = tiles.find((t) => t.id === openTileId && t.revealed) ?? null;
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
        {home && !players ? (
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
          {!consoleScreen && (!home || players) && (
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
              (!home || players) && { key: 'home', label: 'Home', onSelect: goHome },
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
          atHome={home && !players}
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

      {home && !players && (
        <Home
          games={myGames}
          history={history}
          onPick={switchGame}
          onSpectate={spectate}
          displayName={displayName}
          onOpenAccounts={() => setAccountsOpen(true)}
          accountsOpen={Boolean(accountsOpen)}
          onRefresh={refreshHome}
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
            <Admin onViewAs={enterView} onPractice={startPractice} isAdmin={isAdmin} modes={modModes} headerSlot={headerSlot} />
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
          <Practice onLeave={openConsole} />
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
        <>
          {/* The name/status/team line and its "reconnecting" warning moved up
              into the sticky header (#app-header). */}

          {game.game.status === 'finished' && (
            <p className="banner">
              {teams.find((t) => t.id === game.game.winner_team_id)?.name} wins.
            </p>
          )}
          {isFinished && (
            <Awards
              game={game.game} refreshKey={events?.[0]?.id}
              winner={teams.find((t) => t.id === game.game.winner_team_id)?.name}
            />
          )}

          {/* Placement can happen well ahead of the scheduled time, but the
              time itself is still worth a captain keeping an eye on while
              arranging ships — it says nothing changes if it runs out. */}
          {isPreparation && myTeamId && (
            <StartTimeBadge startsAt={game.game.starts_at} mode={game.game.mode} />
          )}

          {/* Prep only, and first: naming the team is the opening move, and
              once the game starts the name is settled. An admin can still
              rename either team from the console if one has to be fixed
              mid-event — rename_team itself has no phase guard. */}
          {isPreparation && myRole === 'captain' && myTeam && (
            <section className="card">
              <h2>Your team</h2>
              <TeamNameEditor team={myTeam} onRenamed={() => game.refresh()} />
            </section>
          )}

          {isPreparation && myTeamId && (
            <CaptainPlacement
              isCaptain={myRole === 'captain'}
              teamId={myTeamId}
              teamName={myTeam?.name ?? 'your'}
              fleet={game.game.fleet}
              shipsPlaced={myFleet.length}
              onPlaced={() => game.refresh()}
            />
          )}

          {/* No board layout to sit beside yet, so full width same as always.
              Once the boards appear the feed moves into the left column. */}
          {isPreparation && <EventFeed events={events} teams={teams} myTeamId={myTeamId} />}

          {/* Nothing here means anything until the game starts: there is no
              enemy to shoot at, your own fleet is the thing you are still
              arranging above, and no tile can be locked in yet. Showing all
              three during preparation left the placement board sharing the
              screen with two boards that could only say "not yet", and pushed
              the one thing a captain has to do off the top. */}
          {!isPreparation && (
          <>
          {/* PROTOTYPE: the live prompt (claim / continue / finish) moved into
              the tab row below as a one-line label — see .next-move-tab. The
              full card stays only for "finished", which the tab-row label
              doesn't cover and which already reads as an event, not an
              ongoing prompt. */}
          {isFinished && (
            <NextMove
              activeCount={activeCount}
              maxActive={maxActive}
              canClaim={canClaim}
              isFinished={isFinished}
            />
          )}
          <section className="boards">
            <div className="board-layout">
              {/* Stats sit above the activity feed in the same left-hand
                  column: read-only context first, then the scrolling log
                  underneath it, height-capped so a long game doesn't grow
                  the page underneath it. */}
              <div className="feed-col">
                <StatsPanel gameId={boardGameId} teams={teams} myTeamId={myTeamId} />
                <EventFeed events={events} teams={teams} myTeamId={myTeamId} />
              </div>

              <div className="board-col">
                {/* The same tab strip the admin console uses, so this reads as
                    part of the app rather than a second idea about tabs. */}
                <div className="tabs board-tabs" id="board-tabs-row">
                  <button
                    className={boardTab === 'enemy' ? 'on' : ''}
                    onClick={() => setBoardTab('enemy')}
                  >
                    {/* Somebody looking in on another team's game: it is not
                        their fleet, and the banner says whose it is. */}
                    {spectating && !ownBoard ? 'Their shots' : 'Enemy waters'}
                  </button>
                  <button
                    className={boardTab === 'fleet' ? 'on' : ''}
                    onClick={() => setBoardTab('fleet')}
                  >
                    {spectating && !ownBoard ? 'Their fleet' : 'Your fleet'}
                  </button>
                  {!isFinished && (
                    <span className="next-move-tab">{nextMoveTitle}</span>
                  )}
                </div>

                <Sinkings
                  scope={`${boardGameId}:${myTeamId}`}
                  live={isActive && Boolean(myTeamId) && !viewing}
                  tiles={tiles}
                  myShipCells={myShipCells}
                  enemyShots={enemyShots}
                  fleet={game.game.fleet}
                  teams={teams}
                  myTeamId={myTeamId}
                  muted={muted}
                  onSide={setBoardTab}
                >
                {(wreck) => (boardTab === 'enemy' ? (
                  <div id="enemy-board-section">
                    <EnemyGrid
                      tiles={tiles}
                      onClaim={onClaim}
                      onInspect={(tile) =>
                        setOpenTileId((id) => (id === tile.id ? null : tile.id))}
                      openTileId={openTileId}
                      canClaim={canClaim}
                      busyTileId={busyTileId}
                      shotResult={shotResult}
                      petPick={petPicking}
                      onPetPick={onPetPick}
                      wreck={wreck?.side === 'enemy' ? wreck : null}
                    />
                    <BoardLegend view="enemy" />
                    {openTile && (
                      <EvidencePanel
                        title={openTile.name}
                        coord={coordLabel(
                          fromPosition(openTile.position).row,
                          fromPosition(openTile.position).col
                        )}
                        meta={
                          // No claim: only a finished game opens such a tile
                          // (20261207200000) -- one this team never went for.
                          !openTile.claim_id
                            ? (openTile.previewed
                              ? 'Previewed from the pet jar, never locked in'
                              : 'Never locked in')
                            : tileProgressText(openTile) +
                              (openTile.claim_status === 'fired'
                                ? ` · fired, ${openTile.claim_result}` +
                                  (openTile.ship_sunk ? ' — ship sunk!' : '')
                                : openTile.paused
                                  ? ' · unlocked by an organiser — lock it in again'
                                  : ' · not yet fired')
                        }
                        empty={!openTile.claim_id ? null : undefined}
                        items={evidence.filter((e) => e.claim_id === openTile.claim_id)}
                        onClose={() => setOpenTileId(null)}
                      />
                    )}
                  </div>
                ) : (
                  <div id="fleet-board-section">
                    <MyFleet
                      myShipCells={myShipCells}
                      enemyShots={enemyShots}
                      tiles={tiles}
                      wreck={wreck?.side === 'fleet' ? wreck : null}
                    />
                    <BoardLegend view="fleet" />
                  </div>
                ))}
                </Sinkings>
              </div>

              {/* The two slots are what a player checks and acts on most
                  often mid-game, so they sit at the very top of the column
                  beside the board rather than under the score. */}
              <div className="side-col">
                {/* Hidden once the game is finished. The slots carry working
                    upload controls, and a submit that completes a tile fires
                    the shot — so leaving them on screen after a result
                    invited a team to finish a tile it was still working on
                    and fire into a match that was already decided. 0027
                    refuses that server-side; this stops the page offering it
                    in the first place. */}
                {!isFinished && (
                  <ActiveTiles
                    tiles={tiles}
                    maxActive={maxActive}
                    gameId={boardGameId}
                    teamId={myTeamId}
                    onRefresh={() => game.refresh()}
                    onFired={(tile, result) => {
                      // Sound/animation come from the realtime subscription
                      // above, not from here — but this client already knows
                      // the result, so an un-delayed refresh would color the
                      // tile and show its result before its own gif/sound had
                      // even started. Wait out the same beat everyone else's
                      // realtime-triggered reveal does.
                      clearTimeout(resultRevealTimerRef.current);
                      clearTimeout(resultHideTimerRef.current);
                      setShotResult(null);
                      resultRevealTimerRef.current = setTimeout(() => {
                        // A shot can be submitted while "Your fleet" is open.
                        // Bring its destination into view so the local result
                        // is never hidden on the other board tab.
                        setBoardTab('enemy');
                        setShotResult({ tileId: tile.id, result, nonce: Date.now() });
                        game.refresh();
                        resultHideTimerRef.current = setTimeout(
                          () => setShotResult(null),
                          SHOT_RESULT_DURATION_MS
                        );
                      }, REVEAL_DELAY_MS);
                    }}
                  />
                )}

                {!isFinished && myTeamId && (
                  <PetJar
                    gameId={boardGameId}
                    teamId={myTeamId}
                    count={myTeam?.pet_jar_count ?? 0}
                    tiles={tiles}
                    onRefresh={() => game.refresh()}
                    pickMode={petPicking}
                    // Turning the mode on brings the board it applies to into
                    // view: the button is in the side column, which is on
                    // screen next to either board tab.
                    onPickMode={(on) => { setPetPick(on); if (on) setBoardTab('enemy'); }}
                    preview={petPreview}
                    onDismissPreview={() => setPetPreview(null)}
                  />
                )}
              </div>
            </div>
          </section>
          </>
          )}
        </>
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
          on={home ? (players ? 'players' : 'home') : suggesting ? null : view}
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
