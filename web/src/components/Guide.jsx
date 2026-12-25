import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';

/**
 * The player-facing "How to Play" guide: a welcome screen, a spotlighted
 * step-by-step tour of the real UI, a quick-reference version of the same
 * steps for browsing later, and an empty Q&A section for event-specific
 * questions to be filled in by whoever runs the event.
 *
 * Modelled on hs-bingo's guide.js/guide modal, adapted to React: state lives
 * in this one component instead of a handful of global functions, and the
 * "which board tab is showing" concern is handed back to App via `onTabNeed`
 * rather than reached for directly, since App already owns that state.
 */

const SEEN_KEY = 'hs-battleships:guide-seen';

// Fill these in with the event's own frequently-asked questions. Left empty
// on purpose — this is the "leave the Q&A section" part of the guide.
const QA_ITEMS = [
  // { q: 'What counts as valid proof for a tile?', a: '…' },
];

/**
 * The steps, before this game gets hold of them.
 *
 * Two things here are not knowable at module scope. `{maxActive}` is a column
 * on the game — it was written out as "three" once, which is right for the
 * default and wrong for any game an organiser sets differently, and a guide
 * that states a rule the server does not enforce is worse than one that stays
 * quiet. And `phase` names the game status a step only makes sense in: the
 * fleet yard exists during preparation and nowhere else, so once the game is
 * running that step was pointing at an element that is not on the page — the
 * card came up with no highlight and nothing to look at.
 *
 * Both are resolved by buildSteps() below, per game, on every render of the
 * guide.
 */
const TOUR_STEPS = [
  {
    targetId: 'app-header',
    title: '🎯 Battleships, Played on a Task Grid',
    body: 'Two teams, each with a hidden 10×10 fleet. The enemy grid is also a '
      + '100-tile task board — every tile hides both an OSRS task <em>and</em> a '
      + 'square of the enemy\'s ships.<br><br>'
      + 'There is <strong>no turn order</strong>. Your team plays whenever it has a '
      + 'free slot — claim a tile, complete its task, and the shot resolves the '
      + 'moment you do.',
  },
  {
    targetId: 'fleet-placer-section',
    // Preparation only. CaptainPlacement is the only thing that renders this
    // id, and App renders that only while the game is in `placement`.
    phase: 'placement',
    title: '⚓ Placing Your Fleet',
    body: 'Before the game starts, your <strong>captain</strong> places your team\'s fleet — '
      + 'ships of size <strong>2, 3, 3, 4, 5</strong> — on your own board.<br><br>'
      + 'Pick a hull, click its top-left cell, press <strong>R</strong> to rotate. '
      + '<strong>Ships may not touch, not even at the corners</strong> — every ship needs '
      + 'at least one clear cell around it.<br><br>'
      + 'Fleets <strong>freeze the moment the game starts</strong> — for players, captains '
      + 'and admins alike.',
  },
  {
    targetId: 'enemy-board-section',
    title: '🌊 Enemy Waters — Claiming a Tile',
    body: 'This is the enemy\'s 100-tile grid, labelled <strong>A1..J10</strong>. Every tile\'s '
      + 'task is hidden until your team claims it — picking is blind, there is no '
      + 'question to weigh first.<br><br>'
      + 'Click any unclaimed tile to <strong>lock it in</strong>. That reveals the task to your '
      + 'team only, and takes one of your active slots.',
  },
  {
    targetId: 'active-tiles-section',
    title: '🗂️ Active Tiles — Your Slots',
    body: 'A team can hold at most <strong>{maxActive}</strong> claimed tiles at once. '
      + 'No new tile can be claimed until one of the current ones is fired.<br><br>'
      + 'Each card shows the task for a tile you have locked in. An empty slot '
      + 'means you are free to claim another tile on the enemy board.',
  },
  {
    targetId: 'active-tiles-section',
    title: '📸 Firing — Submit Proof to Shoot',
    body: 'Complete the tile\'s in-game task, then attach a screenshot — drop a file, '
      + 'paste from your clipboard, or choose one from disk.<br><br>'
      + 'Click anywhere on a tile\'s card to <strong>select it</strong> (it lights up) — '
      + 'that is where the next <strong>Ctrl+V</strong> lands, so this matters when you '
      + 'have more than one active tile.<br><br>'
      + 'The submission that meets the required count <strong>is</strong> the shot: '
      + 'there is no separate "mark complete" button. HIT or MISS resolves immediately '
      + 'against the enemy\'s hidden placement, and the slot frees up.',
  },
  {
    targetId: 'fleet-board-section',
    tab: 'fleet',
    title: '🛡️ Your Fleet — Taking the Damage',
    body: 'Switch to the <strong>Your fleet</strong> tab to see your own board: where your '
      + 'ships sit, and where the enemy has fired back.<br><br>'
      + 'A hit here is <strong>damage</strong>, always shown in red. Once every cell of a ship '
      + 'has been hit it goes dark — the ship, not just the square, is gone. When every '
      + 'ship on a team\'s board is sunk, that team loses.',
  },
  {
    targetId: 'pet-jar-section',
    title: '🐾 Pet / Jar — Preview a Tile',
    body: 'Got a pet or jar drop that is not tied to any tile? Submit a screenshot of it '
      + 'here to earn a <strong>preview charge</strong>.<br><br>'
      + 'Spend a charge on any tile you have not yet claimed to see its <strong>task and '
      + 'artwork</strong> ahead of time — without revealing whether it hides a ship. '
      + 'Scouting ahead costs a charge either way.',
  },
  {
    targetId: 'event-feed-section',
    title: '📰 Activity Feed',
    body: 'A live log of everything happening in the game — claims, shots, sinks, and '
      + 'more.<br><br>'
      + 'Most lines (a shot, a sunk ship, the game ending) are visible to both teams. Lines '
      + 'marked <strong>Team only</strong> — like evidence being submitted, or an organiser '
      + 'taking a submission back — are only ever shown to your own team. If a withdrawn submission takes '
      + 'a shot off the board, the other team is told that much and no more: never '
      + 'which square or which tile.',
  },
  {
    targetId: 'stats-panel-section',
    title: '📊 Stats',
    body: 'Live numbers for both teams: shots fired, hits, misses, accuracy, tiles '
      + 'claimed, and ships sunk. Click <strong>edit</strong> to choose which rows show.<br><br>'
      + '<strong>Every hit is worth exactly one point</strong> — so the Hits row doubles as the '
      + 'score. Nothing else on this panel affects the outcome; it is here to help you '
      + 'read the game, not to keep score in a second place.',
  },
  {
    targetId: 'app-header',
    title: '🏆 Winning',
    body: 'The game ends the moment one team\'s entire fleet — all five ships — has '
      + 'been sunk. The other team wins.<br><br>'
      + 'You now know everything there is to know. Jump into enemy waters, or open the '
      + '<strong>Quick Reference</strong> any time you need a reminder.',
  },
];

/**
 * Snakes and Ladders. The same tour and reference, pointed at the snakes
 * screen (SnakesGame, SnakesTurnPanel). Steps marked LIVE point at the turn
 * panel and the standings, which only exist once the game has started; before
 * that the screen is the board and the feed, so those are all a waiting team
 * gets shown.
 */
const LIVE = ['active', 'finished'];
const SNAKES_STEPS = [
  {
    targetId: 'app-header',
    title: '🐍 Snakes and Ladders',
    body: 'Every team races along the same <strong>100-tile path</strong>. Each tile is an '
      + 'OSRS task: roll the die, complete the tile you land on, roll again.<br><br>'
      + 'There is <strong>no turn order</strong> between teams. Your team rolls as soon as '
      + 'its tile is done, and <strong>anyone on the team</strong> can roll or upload proof.',
  },
  {
    targetId: 'snakes-board-section',
    title: '🗺️ The Board',
    body: 'Tiles 1 to 100 wind up the board, with every team\'s marker on it.<br><br>'
      + 'Land at the <strong>foot of a ladder</strong> 🪜 and you climb to its top. Land on '
      + 'a <strong>snake\'s head</strong> 🐍 and you slide down to its tail. They only work '
      + 'when you <strong>land</strong> on them; passing over does nothing.<br><br>'
      + 'Once the game runs, press any tile to read its task. Tiles your team has '
      + 'completed turn green.',
  },
  {
    targetId: 'snakes-turn-section',
    phase: LIVE,
    title: '🎲 Rolling the Die',
    body: 'Press <strong>Roll the die</strong> to move 1–6 tiles. You can roll from Start, '
      + 'or once the tile you stand on is <strong>complete</strong>.<br><br>'
      + 'Tiles your team already completed are <strong>skipped</strong>, so you always land '
      + 'on new work. Overshoot 100 and you <strong>bounce back</strong> by the extra.<br><br>'
      + 'Every roll shows here under the die, whoever on the team made it.',
  },
  {
    targetId: 'snakes-task-section',
    phase: LIVE,
    title: '📸 Completing a Tile',
    body: 'Your current tile and its task. Press the <strong>?</strong> next to the name '
      + 'for the full details.<br><br>'
      + 'Press <strong>Upload proof</strong>, drop a screenshot on it, or just '
      + '<strong>paste</strong> (Ctrl+V). Some tiles need more than one screenshot; the '
      + 'counter shows how far you are.<br><br>'
      + 'The screenshot that meets the requirement <strong>completes the tile</strong>. '
      + 'There is no separate button. Then you roll again.',
  },
  {
    targetId: 'snakes-rollback-section',
    phase: LIVE,
    title: '⏪ Rollbacks',
    body: 'Stuck on a tile you would rather not do? Press <strong>Use a rollback</strong> '
      + 'to move your team back and land on another tile.<br><br>'
      + 'The first rollback goes back <strong>1–3 tiles</strong>, the second '
      + '<strong>one die</strong>, and after that <strong>the higher of two dice</strong>. '
      + 'Completed tiles are skipped on the way, and snakes still bite.',
  },
  {
    targetId: 'snakes-rollback-section',
    phase: LIVE,
    title: '🐾 Earning Rollbacks',
    body: 'Two ways to get one:<br><br>'
      + '<strong>Pass tile 40.</strong> The first tile your team completes at 40 or '
      + 'higher earns a free rollback, once per game.<br><br>'
      + '<strong>Trade a pet.</strong> Got a pet while working on a tile? Press '
      + '<strong>Got a pet? Trade it for a rollback</strong> and upload the screenshot. '
      + 'Your team gets <strong>+1 rollback</strong>, but the tile is <strong>not</strong> '
      + 'completed. A pet counts for the tile <em>or</em> a rollback, never both. One '
      + 'trade per tile, and not on tile 100.',
  },
  {
    targetId: 'snakes-standings-section',
    phase: LIVE,
    title: '🏁 Standings',
    body: 'Every team, furthest along first, with the tile it is on.<br><br>'
      + 'Press a team to find its tile on the board.',
  },
  {
    targetId: 'event-feed-section',
    title: '📰 Activity Feed',
    body: 'A live log of the race: every roll, ladder, snake, completed tile and '
      + 'rollback, for every team.<br><br>'
      + 'Your own team\'s uploads show here too, for your team only.',
  },
  {
    targetId: 'app-header',
    title: '🏆 Winning',
    body: 'The first team to <strong>complete tile 100</strong> wins. Landing on it is not '
      + 'enough: the task has to be done.<br><br>'
      + 'If the organiser ends the game before anyone finishes, the team furthest along '
      + 'wins.<br><br>'
      + 'That is everything. Open the <strong>Quick Reference</strong> any time you need a '
      + 'reminder.',
  },
];

/**
 * Territory. The tour and reference for the map screen (TerritoryGame). The
 * place panel and the standings only exist once the game has started; before
 * that a team sees the map and the feed.
 */
const TERRITORY_STEPS = [
  {
    targetId: 'app-header',
    title: '⚔️ Territory',
    body: 'The whole of Gielinor, carved into <strong>64 places</strong>, from Varlamore to '
      + 'Morytania. Every place has an OSRS task. Finish it and the place is '
      + '<strong>yours</strong>.<br><br>'
      + 'Every team starts on its <strong>home</strong>. A home has no task and can never '
      + 'be taken. <strong>Anyone on the team</strong> can work on places and upload proof.',
  },
  {
    targetId: 'territory-map-section',
    title: '🗺️ The Map',
    body: 'Each place is coloured by the team that holds it. Lines join places that '
      + '<strong>border</strong> each other; dashed lines are boat and other travel routes.'
      + '<br><br>'
      + 'You can only go for a place <strong>linked to land you hold</strong>. Those glow '
      + 'gold. Drag to move around the map and use the buttons to zoom.',
  },
  {
    targetId: 'territory-place-section',
    phase: LIVE,
    title: '📸 Taking a Place',
    body: 'Press a place to read its task. Upload, drop or <strong>paste</strong> (Ctrl+V) a '
      + 'screenshot to start on it.<br><br>'
      + 'Your team can work on <strong>2 places at a time</strong>. The screenshot that meets '
      + 'the task <strong>captures the place</strong>. There is no separate button.<br><br>'
      + 'Changed your mind? <strong>Give up this place</strong> frees the slot. Your '
      + 'screenshots are kept for if you come back to it.',
  },
  {
    targetId: 'territory-place-section',
    phase: LIVE,
    title: '🗡️ Stealing',
    body: 'A place another team holds is taken the same way: <strong>do its task</strong>, at '
      + 'the same target. They keep it until you finish.<br><br>'
      + 'Your first screenshot on it tells everyone you are <strong>attacking</strong>, so '
      + 'they see it coming. Lose a place and your old screenshots for it no longer count: '
      + 'taking it back starts from zero.',
  },
  {
    targetId: 'territory-standings-section',
    phase: LIVE,
    title: '👑 Score',
    body: 'One point for every place you hold, plus a <strong>bonus</strong> for every region '
      + 'you hold <strong>whole</strong> (Misthalin, Asgarnia, Kandarin and the rest).<br><br>'
      + 'Press a team to find its home on the map.',
  },
  {
    targetId: 'event-feed-section',
    title: '📰 Activity Feed',
    body: 'Every capture, steal and attack, for every team.<br><br>'
      + 'Your own team\'s uploads show here too, for your team only.',
  },
  {
    targetId: 'app-header',
    title: '🏆 Winning',
    body: 'When the timer runs out, the <strong>highest score wins</strong>. On a tie, the '
      + 'team whose last capture came <strong>first</strong> wins.<br><br>'
      + 'The organiser can also end the game early; the score at that moment counts.'
      + '<br><br>That is everything. Open the <strong>Quick Reference</strong> any time you '
      + 'need a reminder.',
  },
];

/**
 * Bingo (docs/bingo-rules.md). The card, the panel and the standings only exist
 * once the game has started; before that a team sees the start time and the feed.
 */
const BINGO_STEPS = [
  {
    targetId: 'app-header',
    title: '🎯 Bingo',
    body: 'Every team plays the <strong>same card</strong>. Each tile is an OSRS task, and each '
      + 'completed tile is worth <strong>one point</strong>.<br><br>'
      + 'The card stays hidden until the organiser starts the game. From then on '
      + '<strong>every tile is open</strong>, in any order, and <strong>anyone on the '
      + 'team</strong> can upload proof.',
  },
  {
    targetId: 'bingo-card-section',
    phase: LIVE,
    title: '🗂️ Your Card',
    body: 'Press a tile to read its task.<br><br>'
      + 'A <strong>green</strong> tile with a tick is done. A <strong>dashed gold</strong> edge '
      + 'means your team has sent something in, but not enough yet.<br><br>'
      + 'There is nothing to claim and no limit: work on as many tiles at once as you like.',
  },
  {
    targetId: 'bingo-tile-section',
    phase: LIVE,
    title: '📸 Completing a Tile',
    body: 'Press a tile, then upload, drop or <strong>paste</strong> (Ctrl+V) your screenshot. '
      + 'Press the <strong>?</strong> next to the name for the full details.<br><br>'
      + 'Some tiles need more than one screenshot; the counter shows how far you are. The '
      + 'screenshot that meets the task <strong>completes the tile</strong>. There is no '
      + 'separate button.',
  },
  {
    targetId: 'bingo-standings-section',
    phase: LIVE,
    title: '🏁 Standings',
    body: 'Every team, most tiles first.<br><br>'
      + 'Press a team to see <strong>which</strong> tiles it has finished. Its screenshots and '
      + 'its half-done tiles stay private, and so do yours.',
  },
  {
    targetId: 'event-feed-section',
    title: '📰 Activity Feed',
    body: 'Every completed tile, for every team.<br><br>'
      + 'Your own team\'s uploads show here too, marked <strong>Team only</strong>.',
  },
  {
    targetId: 'app-header',
    title: '🏆 Winning',
    body: 'The game ends when a team <strong>fills the whole card</strong>, when the timer runs '
      + 'out, or when the organiser ends it.<br><br>'
      + 'The <strong>most completed tiles</strong> wins. On a tie, the team that got there '
      + '<strong>first</strong> wins. If the organiser set a <strong>line bonus</strong>, full rows and columns score extra and most points wins.<br><br>'
      + 'That is everything. Open the <strong>Quick Reference</strong> any time you need a '
      + 'reminder.',
  },
];

/** Region Bingo (docs/region-bingo-rules.md). `{threshold}` is set per game. */
const REGIONS_STEPS = [
  {
    targetId: 'app-header',
    title: '🌍 Region Bingo',
    body: 'Gielinor is split into <strong>11 regions</strong>, each with its own tasks. '
      + 'Score points in a region to open the next one.<br><br>'
      + 'Every team plays the same tasks with <strong>its own progress</strong>. No team can '
      + 'take or block a region for another.',
  },
  {
    targetId: 'regions-map-section',
    title: '🗺️ The Map',
    body: 'When the game starts, your <strong>captain</strong> picks your first region. '
      + 'You can start on its tasks from that moment.<br><br>'
      + 'Press a region you have opened to zoom in on its tasks. <strong>World map</strong> takes '
      + 'you back. The tasks of a region you have not opened stay hidden.',
  },
  {
    targetId: 'regions-side-section',
    phase: LIVE,
    title: '📸 Completing a Task',
    body: 'Press a task in an open region, then upload, drop or <strong>paste</strong> (Ctrl+V) '
      + 'your screenshot. Work on as many as you like, in any order.<br><br>'
      + 'Harder tasks are worth <strong>more points</strong>. You get the points when the task is '
      + 'complete; a half-done task scores nothing.',
  },
  {
    targetId: 'regions-map-section',
    title: '🔓 Opening Another Region',
    body: 'Reach <strong>{threshold}%</strong> of a region\'s points and that region is complete. '
      + 'Every completed region earns your team <strong>one pick</strong>.<br><br>'
      + '<strong>Anyone on the team</strong> can spend it, on <strong>any region</strong>: it does '
      + 'not have to be next door. You are asked to confirm first, and you can save a pick for '
      + 'later.<br><br>'
      + 'Regions you have opened stay open, and their unfinished tasks still count.',
  },
  {
    targetId: 'regions-standings-section',
    phase: LIVE,
    title: '🏁 Standings',
    body: 'Every team, most points first, with the regions it has opened. A tick marks a '
      + 'complete one.<br><br>Press a region there to look at it on the map.',
  },
  {
    targetId: 'event-feed-section',
    title: '📰 Activity Feed',
    body: 'Every region opened and every task completed, for every team. A task in a region you '
      + 'have not opened is not named, so nothing is given away.<br><br>'
      + 'Your own team\'s uploads show here too, marked <strong>Team only</strong>.',
  },
  {
    targetId: 'app-header',
    title: '🏆 Winning',
    body: 'When the timer runs out or the organiser ends the game, the <strong>most points</strong> '
      + 'wins. On a tie, the team that got there <strong>first</strong> wins.<br><br>'
      + 'That is everything. Open the <strong>Quick Reference</strong> any time you need a '
      + 'reminder.',
  },
];

/**
 * Challenge (docs/challenge-mode.md). An event counts off the hiscores, on a
 * number the player sends in, or shows both; the steps say what to look for
 * rather than which it is, because the event's own card says that.
 */
const CHALLENGE_STEPS = [
  {
    targetId: 'app-header',
    title: '⏱️ Challenges',
    body: 'A short event, such as Boss or Skill of the Week. It has a start, an end and '
      + '<strong>one ranking</strong>. There is no board.',
  },
  {
    targetId: 'challenge-head-section',
    phase: LIVE,
    title: '📋 What Counts',
    body: 'The card at the top names the boss, skill or activity, says what the event is '
      + '<strong>ranked by</strong>, and shows the time left.<br><br>'
      + '<strong>Hiscores:</strong> your progress is counted for you. You send nothing in.<br>'
      + '<strong>Loot value:</strong> you send in the number yourself, with two screenshots.',
  },
  {
    targetId: 'challenge-signup-section',
    phase: ['setup', 'placement', 'active'],
    title: '✍️ Signing Up',
    body: 'Press <strong>Sign me up</strong>. If the event reads the hiscores, it needs your '
      + '<strong>RuneScape name</strong>, exactly as it is in the game.<br><br>'
      + 'You can still join after the start. The hiscores count from the start of the event, '
      + 'not from when you joined.',
  },
  {
    targetId: 'challenge-mine-section',
    phase: LIVE,
    title: '📸 Your Event',
    body: 'Your own figures. The one with the <strong>gold edge</strong> decides the ranking.'
      + '<br><br>'
      + 'In a loot event, add a screenshot <strong>before you begin</strong> and one '
      + '<strong>when you are done</strong>, and send in your loot value in millions. You can '
      + 'update it until the event ends or an organiser has checked it.',
  },
  {
    targetId: 'challenge-ladder-section',
    phase: LIVE,
    title: '🏆 The Ranking',
    body: 'The <strong>highest figure</strong> when the event ends wins. In a team event, the '
      + 'figures of everyone on the team are added together.<br><br>'
      + 'Hiscores figures come from <strong>Wise Old Man</strong> and can run a little behind '
      + 'the game.<br><br>'
      + 'That is everything. Open the <strong>Quick Reference</strong> any time you need a '
      + 'reminder.',
  },
];

const MODES = {
  battleships: { steps: TOUR_STEPS, subtitle: 'Battleships · Complete Guide', seenKey: SEEN_KEY },
  snakes: {
    steps: SNAKES_STEPS,
    subtitle: 'Snakes and Ladders · Complete Guide',
    seenKey: `${SEEN_KEY}:snakes`,
  },
  territory: {
    steps: TERRITORY_STEPS,
    subtitle: 'Territory · Complete Guide',
    seenKey: `${SEEN_KEY}:territory`,
  },
  bingo: { steps: BINGO_STEPS, subtitle: 'Bingo · Complete Guide', seenKey: `${SEEN_KEY}:bingo` },
  regions: {
    steps: REGIONS_STEPS,
    subtitle: 'Region Bingo · Complete Guide',
    seenKey: `${SEEN_KEY}:regions`,
  },
  challenge: {
    steps: CHALLENGE_STEPS,
    subtitle: 'Challenges · Complete Guide',
    seenKey: `${SEEN_KEY}:challenge`,
  },
};

/**
 * The steps this game actually has, with its own numbers in them.
 *
 * Filtering hits the Quick Reference as well as the tour, deliberately. The
 * reference is not a manual — its whole point over one is the "Highlight in
 * UI" button beside every section, and that button is exactly what a step for
 * a phase you are past cannot do. A section that can only fail is worse
 * company than one that is not there.
 */
function buildSteps({ mode, maxActive, threshold, status, waiting }) {
  return (MODES[mode] ?? MODES.battleships).steps
    // The waiting room is the exception: nothing on it can be highlighted
    // anyway, and it is where a player has time to read the whole game.
    .filter((s) => waiting || !s.phase || [].concat(s.phase).includes(status))
    .map((s) => ({
      ...s,
      body: s.body
        .replaceAll('{maxActive}', String(maxActive))
        .replaceAll('{threshold}', String(threshold)),
    }));
}

/**
 * On a phone the tour card covers the lower half of the screen, so the part it
 * talks about goes to the top; elsewhere it only has to be in view.
 */
function scrollToTarget(el) {
  const phone = window.matchMedia('(max-width: 620px)').matches;
  el?.scrollIntoView({ behavior: 'smooth', block: phone ? 'start' : 'nearest' });
}

const Guide = forwardRef(function Guide({
  autoShow, onTabNeed, onTargetNeed, maxActive = 3, threshold = 50, status, mode = 'battleships', waiting = false,
}, ref) {
  const steps = useMemo(
    () => buildSteps({ mode, maxActive, threshold, status, waiting }),
    [mode, maxActive, threshold, status, waiting]
  );
  // The current tour step's target is not on the page (the waiting room).
  const [missing, setMissing] = useState(false);
  const { subtitle, seenKey } = MODES[mode] ?? MODES.battleships;
  // 'closed' | 'welcome' | 'tour' | 'reference' | 'qa' | 'spotlight'
  const [phase, setPhase] = useState('closed');
  const [step, setStep] = useState(0);
  const [returnPhase, setReturnPhase] = useState('reference');
  const [isFirstWelcome, setIsFirstWelcome] = useState(false);
  const spotlightTimer = useRef(null);
  const autoShown = useRef(false);

  useImperativeHandle(ref, () => ({
    openWelcome: () => {
      setIsFirstWelcome(false);
      setPhase('welcome');
    },
    openReference: () => setPhase('reference'),
    openQa: () => setPhase('qa'),
  }));

  useEffect(() => {
    if (!autoShow || autoShown.current) return;
    autoShown.current = true;
    // Per mode: having seen the battleships guide says nothing about snakes.
    if (!safeGet(seenKey)) {
      // Record the automatic welcome immediately. Previously this happened
      // only after completing every tour step, so dismissing the guide made it
      // reopen after every refresh.
      safeSet(seenKey);
      setIsFirstWelcome(true);
      setPhase('welcome');
    }
  }, [autoShow, seenKey]);

  useEffect(() => () => clearTimeout(spotlightTimer.current), []);

  // Position the spotlight ring around the current step's target, and switch
  // the board tab if this step needs one. Re-runs on resize/scroll while a
  // spotlight is showing, since the board reflows at narrower widths.
  useEffect(() => {
    const showingTour = phase === 'tour' && step < steps.length;
    if (!showingTour) return;
    const target = steps[step];
    if (target.tab) onTabNeed?.(target.tab);
    onTargetNeed?.(target.targetId);

    function place() {
      const el = document.getElementById(target.targetId);
      const ring = document.getElementById('guide-spotlight-ring');
      setMissing(!el);
      if (!el || !ring) { if (ring) ring.style.display = 'none'; return; }
      const rect = el.getBoundingClientRect();
      const pad = 6;
      ring.style.display = 'block';
      ring.style.top = `${rect.top - pad}px`;
      ring.style.left = `${rect.left - pad}px`;
      ring.style.width = `${rect.width + pad * 2}px`;
      ring.style.height = `${rect.height + pad * 2}px`;
    }

    // Once per step, so the page can still be scrolled while reading.
    function show() {
      place();
      scrollToTarget(document.getElementById(target.targetId));
    }

    // Double rAF: one for the tab switch to commit, one for layout to settle.
    const raf = requestAnimationFrame(() => requestAnimationFrame(show));
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [phase, step, steps, onTabNeed, onTargetNeed]);

  function clearSpotlightRing() {
    const ring = document.getElementById('guide-spotlight-ring');
    if (ring) ring.style.display = 'none';
  }

  function startTour() {
    setStep(0);
    setPhase('tour');
  }

  function endTour() {
    clearSpotlightRing();
    setPhase('closed');
  }

  function next() {
    setStep((s) => Math.min(s + 1, steps.length));
    if (step + 1 >= steps.length) {
      safeSet(seenKey);
      clearSpotlightRing();
    }
  }

  function prev() {
    setStep((s) => Math.max(s - 1, 0));
  }

  function spotlightFromReference(targetId, from) {
    setReturnPhase(from ?? 'reference');
    setPhase('spotlight');
    onTargetNeed?.(targetId);
    clearTimeout(spotlightTimer.current);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = document.getElementById(targetId);
      const ring = document.getElementById('guide-spotlight-ring');
      if (!el || !ring) return;
      const rect = el.getBoundingClientRect();
      const pad = 6;
      ring.style.display = 'block';
      ring.style.top = `${rect.top - pad}px`;
      ring.style.left = `${rect.left - pad}px`;
      ring.style.width = `${rect.width + pad * 2}px`;
      ring.style.height = `${rect.height + pad * 2}px`;
      scrollToTarget(el);
    }));
    spotlightTimer.current = setTimeout(() => resumeFromSpotlight(from), 8000);
  }

  function resumeFromSpotlight(from) {
    clearTimeout(spotlightTimer.current);
    clearSpotlightRing();
    setPhase(from ?? returnPhase);
  }

  if (phase === 'closed') {
    return <div id="guide-spotlight-ring" className="guide-spotlight-ring" style={{ display: 'none' }} />;
  }

  return (
    <>
      <div id="guide-spotlight-ring" className="guide-spotlight-ring" style={{ display: 'none' }} />

      {phase === 'spotlight' && (
        <button className="guide-back-btn" onClick={() => resumeFromSpotlight()}>
          ← Back to Guide
        </button>
      )}

      {phase === 'welcome' && (
        <div className="guide-backdrop" onClick={() => setPhase('closed')}>
          <div className="guide-welcome-card" onClick={(e) => e.stopPropagation()}>
            <div className="guide-welcome-icon">📖</div>
            <h2>How to Play</h2>
            <p className="muted">
              {isFirstWelcome
                ? 'New here? The guided tour walks through every part of the app with '
                  + 'live highlights, so you always know exactly where to look.'
                : 'Welcome back! Take the guided tour again or browse the quick reference.'}
            </p>
            <button onClick={startTour}>
              {isFirstWelcome ? '▶ Start Guided Tour' : '▶ Take the Tour Again'}
            </button>
            <div className="guide-or">— or —</div>
            <button className="ghost" onClick={() => setPhase('reference')}>Browse Quick Reference →</button>
            <button className="ghost" onClick={() => setPhase('qa')}>❓ Q&amp;A</button>
          </div>
        </div>
      )}

      {phase === 'tour' && (
        <div className="guide-tour-card">
          {step < steps.length ? (
            <>
              <div className="guide-tour-header">
                <span className="guide-tour-badge">Step {step + 1} of {steps.length}</span>
                <button className="guide-tour-close" onClick={endTour}>✕ End Tour</button>
              </div>
              <h3 dangerouslySetInnerHTML={{ __html: steps[step].title }} />
              <div className="guide-tour-body" dangerouslySetInnerHTML={{ __html: steps[step].body }} />
              {missing && (
                <p className="guide-tour-later">
                  {LIVE.includes(status) && !waiting
                    ? 'This part is not on your screen right now.'
                    : 'You will see this on screen once the game starts.'}
                </p>
              )}
              <div className="guide-tour-progress">
                {steps.map((_, i) => (
                  <span key={i} className={`guide-dot${i === step ? ' on' : ''}`} />
                ))}
              </div>
              <div className="guide-tour-actions">
                <button className="ghost" onClick={prev} disabled={step === 0}>← Back</button>
                <button onClick={next}>{step === steps.length - 1 ? 'Finish ✓' : 'Next →'}</button>
              </div>
              <button className="link guide-tour-skip" onClick={() => setPhase('reference')}>
                Skip to Quick Reference →
              </button>
            </>
          ) : (
            <>
              <div className="guide-tour-header">
                <span className="guide-tour-badge">Tour Complete!</span>
              </div>
              <h3>🎉 You&rsquo;re Ready to Play</h3>
              <p>You now know every part of the app. Jump into the game, or open the Quick
                Reference any time you need a reminder about a specific feature.</p>
              <div className="guide-tour-actions">
                <button className="ghost" onClick={endTour}>Start Playing</button>
                <button onClick={() => setPhase('reference')}>Open Quick Reference</button>
              </div>
            </>
          )}
        </div>
      )}

      {phase === 'reference' && (
        <div className="guide-backdrop" onClick={() => setPhase('closed')}>
          <div className="guide-card" onClick={(e) => e.stopPropagation()}>
            <button className="guide-close-btn" onClick={() => setPhase('closed')}>✕</button>
            <div className="guide-header">
              <div className="guide-title">📖 How to Play</div>
              <div className="guide-subtitle">{subtitle}</div>
            </div>

            <nav className="guide-nav">
              {steps.map((s, i) => (
                <button
                  key={i}
                  className="guide-nav-btn"
                  onClick={() => document.getElementById(`guide-s${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                >
                  {i + 1}. {s.title.replace(/^[^\w]+/u, '')}
                </button>
              ))}
            </nav>

            <div className="guide-body">
              {steps.map((s, i) => (
                <div className="guide-section" key={i} id={`guide-s${i}`}>
                  <div className="guide-step-header">
                    <div className="guide-step-num">{i + 1}</div>
                    <div className="guide-step-title" dangerouslySetInnerHTML={{ __html: s.title }} />
                  </div>
                  <div className="guide-step-body" dangerouslySetInnerHTML={{ __html: s.body }} />
                  {document.getElementById(s.targetId) ? (
                    <button
                      className="guide-spotlight-btn"
                      onClick={() => spotlightFromReference(s.targetId, 'reference')}
                    >
                      👁 Highlight in UI
                    </button>
                  ) : (
                    <p className="guide-tour-later">On screen once the game starts.</p>
                  )}
                </div>
              ))}
            </div>

            <button className="ghost guide-qa-link" onClick={() => setPhase('qa')}>❓ Open Q&amp;A →</button>
          </div>
        </div>
      )}

      {phase === 'qa' && (
        <div className="guide-backdrop" onClick={() => setPhase('closed')}>
          <div className="guide-card qa-card" onClick={(e) => e.stopPropagation()}>
            <button className="guide-close-btn" onClick={() => setPhase('closed')}>✕</button>
            <div className="guide-header">
              <div className="guide-title">❓ Q&amp;A</div>
              <div className="guide-subtitle">Answers to questions specific to this event</div>
            </div>
            <div className="guide-body">
              {QA_ITEMS.length === 0 ? (
                <p className="muted">
                  No questions added yet — this section is left for the event organiser
                  to fill in with whatever comes up (edge cases in a task's wording, how a
                  specific drop counts, etc).
                </p>
              ) : (
                QA_ITEMS.map((item, i) => (
                  <div className="qa-item" key={i}>
                    <div className="qa-q">{item.q}</div>
                    <div className="qa-a">{item.a}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
});

// Storage can throw (a private window, blocked site data). The guide then just
// shows itself again next time, which is the harmless failure.
function safeGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function safeSet(key) {
  try { localStorage.setItem(key, '1'); } catch { /* see safeGet */ }
}

export default Guide;
