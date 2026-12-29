import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { regionByKey } from '../lib/regions.js';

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
    title: '🎯 Battleships',
    body: "Two teams, each with a hidden fleet. Every tile on the enemy grid has an OSRS task, and may hide a ship.<br><br><strong>No turns.</strong> Claim a tile, finish its task, and your shot is fired.",
  },
  {
    targetId: 'fleet-placer-section',
    // Preparation only. CaptainPlacement is the only thing that renders this
    // id, and App renders that only while the game is in `placement`.
    phase: 'placement',
    title: '⚓ Placing Your Fleet',
    body: "Your <strong>captain</strong> places five ships: <strong>2, 3, 3, 4, 5</strong>. Pick a ship, press its top-left cell, and use <strong>Rotate</strong> to turn it.<br><br><strong>Ships may not touch, not even at the corners.</strong> The fleet locks when the game starts.",
  },
  {
    targetId: 'enemy-board-section',
    title: '🌊 Claiming a Tile',
    body: "Press a tile to <strong>lock it in</strong>. Only then do you see its task, and only your team sees it. It takes one of your active slots.",
  },
  {
    targetId: 'active-tiles-section',
    title: '🗂️ Your Active Tiles',
    body: "Your team can hold <strong>{maxActive}</strong> tiles at once. Finish one to free its slot.",
  },
  {
    targetId: 'active-tiles-section',
    title: '📸 Firing',
    body: "Do the task and add a screenshot to the tile’s card. The last one it needs <strong>fires the shot</strong>: HIT or MISS, straight away.<br><br>Pasting with Ctrl+V? Click the right card first.",
  },
  {
    targetId: 'fleet-board-section',
    tab: 'fleet',
    title: '🛡️ Your Fleet',
    body: "The <strong>Your fleet</strong> tab shows where the enemy has hit you, in red. A sunk ship goes dark. Lose all five and you lose the game.",
  },
  {
    targetId: 'pet-jar-section',
    title: '🐾 Pet / Jar — Preview a Tile',
    body: "Got a pet or jar that no tile asks for? Upload it for a <strong>preview</strong>: see the task of any unclaimed tile. It does not show whether a ship is there.",
  },
  {
    targetId: 'event-feed-section',
    title: '📰 Activity Feed',
    body: "Every claim, shot and sunk ship, live. Lines marked <strong>Team only</strong> are seen by your team alone.",
  },
  {
    targetId: 'stats-panel-section',
    title: '📊 Stats',
    body: "Shots, hits, misses and ships sunk, for both teams. <strong>Every hit is one point.</strong>",
  },
  {
    targetId: 'app-header',
    title: '🏆 Winning',
    body: "Sink all five enemy ships and you win.",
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
    body: "Every team races along the same <strong>100 tiles</strong>. Roll the die, do the task you land on, roll again.<br><br><strong>No turns.</strong> Anyone on the team can roll or upload proof.",
  },
  {
    targetId: 'snakes-board-section',
    title: '🗺️ The Board',
    body: "Land at the <strong>foot of a ladder</strong> 🪜 and you climb. Land on a <strong>snake’s head</strong> 🐍 and you slide down. Passing over them does nothing.<br><br>Press any tile to read its task. Green tiles are done.",
  },
  {
    targetId: 'snakes-turn-section',
    phase: LIVE,
    title: '🎲 Rolling the Die',
    body: "You can roll when your tile is <strong>complete</strong>. You move 1 to 6 tiles and skip the ones you already did.<br><br>Go past 100 and you <strong>bounce back</strong> by the extra.",
  },
  {
    targetId: 'snakes-task-section',
    phase: LIVE,
    title: '📸 Completing a Tile',
    body: "Press <strong>Upload proof</strong> and add your screenshot. The counter shows how many the tile needs.<br><br>The last one <strong>completes the tile</strong>. Then you roll again.",
  },
  {
    targetId: 'snakes-rollback-section',
    phase: LIVE,
    title: '⏪ Rollbacks',
    body: "Stuck? <strong>Use a rollback</strong> to go back and land on another tile: first <strong>1 to 3 tiles</strong>, then <strong>one die</strong>, after that <strong>the higher of two dice</strong>.<br><br>Snakes still bite.",
  },
  {
    targetId: 'snakes-rollback-section',
    phase: LIVE,
    title: '🐾 Earning Rollbacks',
    body: "<strong>Reach tile 40.</strong> The first tile you complete at 40 or higher earns one.<br><br><strong>Trade a pet.</strong> Got a pet while on a tile? Trade it for a rollback. The tile stays open, and that pet cannot count for it too. Once per tile, not on tile 100.",
  },
  {
    targetId: 'snakes-standings-section',
    phase: LIVE,
    title: '🏁 Standings',
    body: "Furthest along first. Press a team to find it on the board.",
  },
  {
    targetId: 'event-feed-section',
    title: '📰 Activity Feed',
    body: "Every roll, ladder, snake and completed tile, live. Your own team’s uploads show too, for your team only.",
  },
  {
    targetId: 'app-header',
    title: '🏆 Winning',
    body: "The first team to <strong>complete tile 100</strong> wins. Landing on it is not enough.<br><br>If the organiser ends the game early, the team furthest along wins.",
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
    body: "The map has <strong>64 places</strong>, each with an OSRS task. Finish it and the place is <strong>yours</strong>.<br><br>You start at your <strong>home</strong>, which can never be taken. Anyone on the team can upload proof.",
  },
  {
    targetId: 'territory-map-section',
    title: '🗺️ The Map',
    body: "You can take places <strong>linked to land you hold</strong>. They glow gold. Dashed lines are boats and other travel routes, and count too.",
  },
  {
    targetId: 'territory-place-section',
    phase: LIVE,
    title: '📸 Taking a Place',
    body: "Press a place, read its task and add your screenshot. The last one it needs <strong>captures the place</strong>.<br><br>You can work on <strong>2 places at a time</strong>. <strong>Give up this place</strong> frees one, and keeps your screenshots.",
  },
  {
    targetId: 'territory-place-section',
    phase: LIVE,
    title: '🗡️ Stealing',
    body: "Do the task of another team’s place to take it. They keep it until you finish, and your first screenshot tells everyone you are <strong>attacking</strong>.<br><br>Lose a place and your old screenshots for it no longer count.",
  },
  {
    targetId: 'territory-standings-section',
    phase: LIVE,
    title: '👑 Score',
    body: "One point per place, plus a <strong>bonus</strong> for every <strong>whole region</strong> you hold. Press a team to find its home.",
  },
  {
    targetId: 'event-feed-section',
    title: '📰 Activity Feed',
    body: "Every capture and attack, live. Your own team’s uploads show too, for your team only.",
  },
  {
    targetId: 'app-header',
    title: '🏆 Winning',
    body: "The <strong>highest score</strong> when time runs out, or when the organiser ends the game. On a tie, the team whose last capture came <strong>first</strong> wins.",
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
    body: "Every team plays the <strong>same card</strong>. Each tile is an OSRS task, worth <strong>one point</strong>.<br><br>Once the game starts <strong>every tile is open</strong>, and anyone on the team can upload proof.",
  },
  {
    targetId: 'bingo-card-section',
    phase: LIVE,
    title: '🗂️ Your Card',
    body: "Press a tile to read its task. <strong>Green</strong> is done. A <strong>dashed gold</strong> edge is started, not finished.<br><br>Work on as many as you like.",
  },
  {
    targetId: 'bingo-tile-section',
    phase: LIVE,
    title: '📸 Completing a Tile',
    body: "Press a tile and add your screenshot. The counter shows how many it needs, and the last one <strong>completes the tile</strong>.",
  },
  {
    targetId: 'bingo-standings-section',
    phase: LIVE,
    title: '🏁 Standings',
    body: "Most tiles first. Press a team to see which tiles it has finished. Screenshots and half-done tiles stay private.",
  },
  {
    targetId: 'event-feed-section',
    title: '📰 Activity Feed',
    body: "Every completed tile, live. Lines marked <strong>Team only</strong> are seen by your team alone.",
  },
  {
    targetId: 'app-header',
    title: '🏆 Winning',
    body: "The first team to <strong>fill the card</strong>, or the <strong>most tiles</strong> when the game ends. On a tie, whoever got there <strong>first</strong> wins.<br><br>With a <strong>line bonus</strong>, full rows and columns score extra and most points wins.",
  },
];

/** Region Bingo (docs/region-bingo-rules.md). `{threshold}` and `{passive}` are set per game. */
const REGIONS_STEPS = [
  {
    targetId: 'app-header',
    title: '🌍 Region Bingo',
    body: "Gielinor has <strong>11 regions</strong>, each with its own tasks. Score points in one to open the next.<br><br>Every team has <strong>its own progress</strong>, so nobody can block you.",
  },
  {
    targetId: 'regions-map-section',
    title: '🗺️ The Map',
    body: "Your <strong>captain</strong> picks the first region when the game starts. {passive}Press an open region to see its tasks, and <strong>World map</strong> to go back.",
  },
  {
    targetId: 'regions-side-section',
    phase: LIVE,
    title: '📸 Completing a Task',
    body: "Press a task and add your screenshot. Harder tasks are worth <strong>more points</strong>, and you get them when the task is complete.",
  },
  {
    targetId: 'regions-map-section',
    title: '🔓 Opening Another Region',
    body: "Reach <strong>{threshold}%</strong> of a region’s points and your team earns <strong>one pick</strong>: open <strong>any region</strong> you like.<br><br>Anyone on the team can use it, now or later. Open regions stay open.",
  },
  {
    targetId: 'regions-standings-section',
    phase: LIVE,
    title: '🏁 Standings',
    body: "Most points first. Under your team are its regions, with a tick on the complete ones. Press one to see it on the map.",
  },
  {
    targetId: 'event-feed-section',
    title: '📰 Activity Feed',
    body: "Every region opened and task completed, live. Other teams’ regions stay <strong>secret</strong> until the game ends. Lines marked <strong>Team only</strong> are seen by your team alone.",
  },
  {
    targetId: 'app-header',
    title: '🏆 Winning',
    body: "The <strong>most points</strong> when the game ends. On a tie, whoever got there <strong>first</strong> wins.",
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
    body: "A short event, such as Boss or Skill of the Week, with <strong>one ranking</strong> and no board.",
  },
  {
    targetId: 'challenge-head-section',
    phase: LIVE,
    title: '📋 What Counts',
    body: "<strong>Hiscores:</strong> counted for you, nothing to send in.<br><strong>Loot value:</strong> you send in the number, with two screenshots.",
  },
  {
    targetId: 'challenge-signup-section',
    phase: ['setup', 'placement', 'active'],
    title: '✍️ Signing Up',
    body: "Give your <strong>RuneScape name</strong> exactly as on the hiscores.<br><br>You can join after the start. Hiscores events still count from the beginning.",
  },
  {
    targetId: 'challenge-mine-section',
    phase: LIVE,
    title: '📸 Your Event',
    body: "The figure with the <strong>gold edge</strong> decides the ranking.<br><br>In a loot event, add a screenshot <strong>before you begin</strong> and one <strong>when you are done</strong>, and fill in your loot. You can send it until <strong>15 minutes after the end</strong>, or until an organiser has checked it.",
  },
  {
    targetId: 'challenge-ladder-section',
    phase: LIVE,
    title: '🏆 The Ranking',
    body: "The <strong>highest figure</strong> at the end wins. In a team event, everyone’s figures are added up.<br><br>Hiscores figures can run a little behind the game.",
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
function buildSteps({ mode, maxActive, threshold, passive, status, waiting }) {
  return (MODES[mode] ?? MODES.battleships).steps
    // The waiting room is the exception: nothing on it can be highlighted
    // anyway, and it is where a player has time to read the whole game.
    .filter((s) => waiting || !s.phase || [].concat(s.phase).includes(status))
    .map((s) => ({
      ...s,
      body: s.body
        .replaceAll('{maxActive}', String(maxActive))
        .replaceAll('{threshold}', String(threshold))
        .replaceAll('{passive}', passive
          ? `<strong>${regionByKey.get(passive)?.name}</strong> is open to every team from the start: its points count, but earn no new region. ` : ''),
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
  autoShow, onTabNeed, onTargetNeed, maxActive = 3, threshold = 50, passive = null, status, mode = 'battleships', waiting = false,
}, ref) {
  const steps = useMemo(
    () => buildSteps({ mode, maxActive, threshold, passive, status, waiting }),
    [mode, maxActive, threshold, passive, status, waiting]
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
                ? 'A short tour of the screen, or just the rules.'
                : 'Take the tour again, or just read the rules.'}
            </p>
            <button onClick={startTour}>
              {isFirstWelcome ? '▶ Start Guided Tour' : '▶ Take the Tour Again'}
            </button>
            <div className="guide-or">— or —</div>
            <button className="ghost" onClick={() => setPhase('reference')}>Browse Quick Reference →</button>
            {QA_ITEMS.length > 0 && <button className="ghost" onClick={() => setPhase('qa')}>❓ Q&amp;A</button>}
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
              <p>Read the rules again any time under How to Play.</p>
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
