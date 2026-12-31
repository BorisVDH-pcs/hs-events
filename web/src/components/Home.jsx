import { Suspense, useEffect, useState } from 'react';
import { buyinDue, challengeTick, myAccounts } from '../lib/supabase.js';
import { clockLine, groupGames, isOverdueChallenge, pickLead, splitFinished } from '../lib/homeGames.js';
import { modeLabel } from '../lib/site.js';
import { CLOCK_TICK_MS, metricLabel, rankedLabel } from '../lib/challenge.js';
import { useCountdown, pad } from '../lib/countdown.js';
import GameArt from './GameArt.jsx';
import part from './part.jsx';
import Icon, { SectionTitle } from './Icon.jsx';

// It draws a finished board of every kind of game, so it comes by itself,
// after the events this page is for.
const GameHistory = part(() => import('./GameHistory.jsx'));

/**
 * Where a player lands, and the one screen reachable from everywhere else.
 *
 * WHAT IT REPLACES. Landing used to be decided by invisible state: a
 * localStorage pick per browser, falling back to a ranked `mine[0]`, falling
 * back to the newest game in the whole database. That last step is the one
 * worth naming -- a player who was in nothing at all was shown a stranger's
 * game, with nothing on screen to say that was what had happened. Home makes
 * that case say what it is, and makes the common case explainable: the same
 * player gets the same screen on their phone and their PC, which the stored
 * pick never promised.
 *
 * A LIST, NOT A REDIRECT. It would be one tap cheaper to drop somebody
 * straight into their only running game, and that is exactly the conditional,
 * unexplainable landing this replaces. The active game is the first and
 * largest card instead; one tap, and they can see what they are tapping.
 *
 * ONE EVENT LEADS, THE REST ARE A GRID. The first version of this screen gave
 * every event the same small card and gave the accounts list more weight than
 * any of them, on a page whose whole subject is events. A player opening the
 * app has one question -- what is there to do -- and the answer is one event,
 * so it is drawn once at full size with its artwork, what it is scored on, the
 * clock and the way in. Everything else is a card underneath it.
 *
 * AND THE LEAD CAN BE AN EVENT THEY ARE NOT IN. `mine[0]` was the only
 * candidate before, so a player in nothing led with a sentence apologising for
 * it while the thing to do sat in a small card below. An open event takes the
 * lead when there is nothing of their own to put there: it is the way in,
 * which is what a landing screen is for.
 */
export default function Home({
  games, history, onPick, onSpectate, displayName, onOpenAccounts,
  accountsOpen = false, onRefresh = null, onDinkDemo = null, dinkDemoDone = false,
}) {
  const { mine, open } = groupGames(games);
  const { current, finished } = splitFinished(mine);
  const [accounts, setAccounts] = useState(null);

  // Game history is everybody's finished events (game_history()):
  //   undefined -- not read yet: nothing, rather than a flash of bare cards
  //                that are replaced a moment later;
  //   null      -- this database has no game_history(): the player's own
  //                finished games stand in, as bare rows with no result on
  //                them. The History tab they replace showed exactly that
  //                much, so nobody loses what they had.
  const past = history === undefined ? [] : history ?? finished.map((g) => ({
    gameId: g.gameId,
    gameName: g.gameName,
    mode: g.mode,
    createdAt: g.createdAt,
    startsAt: g.startsAt,
    metric: g.metric,
    myId: g.teamId ?? 'me',
    standings: [],
  }));

  // Read again when My accounts closes, so the prompt below goes away once a
  // name is saved. A failed read keeps what was there: not knowing is not the
  // same as having no names, and must not ask somebody for one they saved.
  useEffect(() => {
    if (accountsOpen) return undefined;
    let live = true;
    myAccounts()
      .then((rows) => { if (live) setAccounts(rows ?? []); })
      .catch(() => {});
    return () => { live = false; };
  }, [accountsOpen]);

  // Events this player is in and still owes a buy-in for (20261207180000).
  // A mark on the card, nothing more: the game's own screen says how to pay.
  const [due, setDue] = useState(() => new Set());
  useEffect(() => {
    buyinDue()
      .then((ids) => setDue(new Set(ids ?? [])))
      .catch(() => setDue(new Set()));
  }, [games]);

  // The cards count down in minutes, so the page is drawn again every minute.
  const [, setMinute] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setMinute((m) => m + 1), 60000);
    return () => window.clearInterval(timer);
  }, []);

  // Challenges past their end time that still say open or running. Nothing on
  // the server closes an event on a clock; challenge_tick does, when a browser
  // calls it, and until now only the challenge's own screen did. So an event
  // nobody opened after its end stayed "running" on every card. Home asks too,
  // the way that screen does: every ten seconds, because ending takes two
  // passes (fetch fresh figures, then settle on them), and for a minute at
  // most -- an event waiting on an organiser ("unscored") is not this page's to
  // keep asking about. The tick is idempotent and locks the row, so a clan's
  // worth of Home pages close it once between them.
  const overdue = (games ?? []).filter((g) => isOverdueChallenge(g)).map((g) => g.gameId).join(',');
  useEffect(() => {
    if (!overdue) return undefined;
    const ids = overdue.split(',');
    let live = true;
    const turn = async () => {
      const did = await Promise.all(ids.map((id) => challengeTick(id).catch(() => null)));
      // Null is "nothing to do", the usual answer; anything else changed a
      // status or queued the fetch, and the list should be read again.
      if (live && did.some(Boolean)) await onRefresh?.();
    };
    turn();
    const timer = window.setInterval(turn, CLOCK_TICK_MS);
    const stop = window.setTimeout(() => window.clearInterval(timer), 6 * CLOCK_TICK_MS);
    return () => { live = false; window.clearInterval(timer); window.clearTimeout(stop); };
  }, [overdue, onRefresh]);

  // A running game of theirs, else the featured event, else their next game,
  // else the open event starting soonest (homeGames.js). Deliberately not tied
  // to the lists below: they say what there is, the lead answers what to do
  // now.
  const { lead, ordered, invites } = pickLead(current, open);
  const mineRest = ordered.filter((g) => g !== lead);
  const openRest = invites.filter((g) => g !== lead);

  const broken = (accounts ?? []).filter((a) => a.wom_found === false);

  return (
    <section className="home">
      <h2 className="home-greeting">
        {displayName ? `Hello, ${displayName}` : 'Hello'}
      </h2>

      {/* Only for somebody with no name saved, and at the top, because it is
          something to do. Everybody else reaches My accounts, and organisers
          the console, from the menu behind the person icon. */}
      {accounts?.length === 0 && (
        <div className="home-no-rsn">
          <Icon name="alert" size={32} />
          <div className="home-no-rsn-words">
            <strong>No RuneScape name saved</strong>
            <span>Events scored from the hiscores need one.</span>
          </div>
          <button type="button" onClick={onOpenAccounts}>Add my name</button>
        </div>
      )}

      {/* ---- The lead ---- */}

      {lead ? (
        <>
          <h3 className="home-lead-title">
            <SectionTitle icon="play">{lead.status === 'active' ? 'Now playing' : 'Next up'}</SectionTitle>
          </h3>
          <LeadCard game={lead} onPick={onPick} due={due.has(lead.gameId)} />
        </>
      ) : (
        <p className="muted home-empty">
          {/* Two nothings, where there used to be three. The third -- "there
              is something open below" -- was a sentence pointing at a card
              four inches down the page, and that card is the lead now, so the
              case cannot arise. These two are still different answers and
              still need different words: a season behind you and never having
              played are not the same thing. */}
          {finished.length > 0
            ? 'Nothing running right now — your finished events are under Game history.'
            : 'You are not in anything yet. When an organiser starts an event it will show up here.'}
        </p>
      )}

      {/* Until it is done; an organiser keeps it, for the list of who is ready. */}
      {onDinkDemo && (
        <div className="home-dink">
          <Icon name={dinkDemoDone ? 'done' : 'play'} size={28} />
          <div className="home-no-rsn-words">
            <strong>{dinkDemoDone ? 'Your Dink is ready' : 'Test your Dink'}</strong>
            <span>{dinkDemoDone ? 'See who else is.' : 'Four easy tasks show whether your drops arrive.'}</span>
          </div>
          <button type="button" className="ghost" onClick={onDinkDemo}>{dinkDemoDone ? 'Open' : 'Start'}</button>
        </div>
      )}

      {/* ---- Your games ----
          What is still to play, and only that. The History tab that used to
          sit beside it is Game history now, further down: the same finished
          events plus everybody else's, with "Yours" one press away. Two
          histories on one page would be one too many. */}

      {mineRest.length > 0 && (
        <>
          <div className="home-section-head"><h3><SectionTitle icon="board">Your games</SectionTitle></h3></div>
          <ul className="home-games">
            {mineRest.map((g) => (
              <li key={g.gameId}><GameCard game={g} onPick={onPick} due={due.has(g.gameId)} /></li>
            ))}
          </ul>
        </>
      )}

      {/* ---- Open to join ----
          Their own section, not mixed in above. An event you could enter and
          an event you are playing are different offers, and the old header
          dropdown had nowhere to say so. */}

      {openRest.length > 0 && (
        <>
          <div className="home-section-head"><h3><SectionTitle icon="join">Open to join</SectionTitle></h3></div>
          <ul className="home-games">
            {openRest.map((g) => (
              <li key={g.gameId}><GameCard game={g} onPick={onPick} due={due.has(g.gameId)} /></li>
            ))}
          </ul>
        </>
      )}

      {/* ---- Game history ----
          Every finished event, everybody's, as a result: who won and how the
          rest finished. Below what there is to do, because it is a place to go
          and look rather than something to act on. */}

      <Suspense fallback={null}><GameHistory games={past} onPick={onPick} onSpectate={onSpectate} /></Suspense>

      {/* Said here because Home is where somebody will actually see it: a name
          WOM never found scores nothing, and the only clue otherwise is a
          ladder entry stuck on zero. */}
      {broken.length > 0 && (
        <p className="error">
          {broken.length === 1
            ? `Wise Old Man has never found ${broken[0].rsn} on the hiscores, so it scores nothing.`
            : `Wise Old Man has never found ${broken.map((a) => a.rsn).join(', ')} on the hiscores, so they score nothing.`}
        </p>
      )}
    </section>
  );
}

// In English like every other word on the page, not in the phone's language.
const DAY_FORMAT = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const TIME_FORMAT = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const dateWords = (at) => `${DAY_FORMAT.format(at).replace(',', '')}, ${TIME_FORMAT.format(at)}`;

/**
 * The event to do something about, at the size of the decision it is.
 *
 * Everything on it is already in the list Home is given. challenge_list and
 * game_signup_list have always returned the start time, the metric and the
 * count; games.js simply dropped them on the floor. So this card costs no
 * migration and no second read -- it just stops throwing away the facts that
 * decide whether somebody signs up tonight.
 *
 * The whole card is the button, as the small ones are. The pill at the bottom
 * is a span that looks like one: a real button inside a button is two targets
 * where a player can see one, and the small one is the one that works.
 */
function LeadCard({ game, onPick, due = false }) {
  const remaining = useCountdown(game.startsAt ?? null);
  const status = cardStatus(game);
  const score = game.mode === 'challenge' ? metricLabel(game.metrics ?? game.metric) : null;
  // Only while it is still ahead. A clock sitting at zero over a game that is
  // already running says nothing, and a countdown under a finished one is a
  // lie.
  const counting = remaining.set && !remaining.started
    && game.status !== 'active' && game.status !== 'finished';

  const units = [
    ['days', remaining.days, 'Days'],
    ['hours', remaining.hours, 'Hours'],
    ['minutes', remaining.minutes, 'Minutes'],
    ['seconds', remaining.seconds, 'Seconds'],
  ];

  const when = whenParts(game, counting);

  return (
    <button
      type="button"
      className={`home-lead ${status.tone}`}
      onClick={() => onPick(game.gameId)}
    >
      {/* The words first and the artwork after them, so that every line on
          the card -- status, name, score, meta, clock, pill, footer -- starts
          at the same left edge. With the art in front, these three began 5rem
          further right than the four blocks below them, and a card with two
          left edges reads as leaning rather than as aligned. */}
      <span className="home-lead-head">
        <span className="home-lead-words">
          <span className="home-status-row">
            <span className={`home-game-status ${status.tone}`}>{status.text}</span>
            {due && <span className="home-buyin-due">Buy-in due</span>}
          </span>
          <span className="home-lead-name">{game.gameName}</span>
          {score && <span className="home-lead-score">{score}</span>}
        </span>
        <span className="home-art lead"><GameArt game={game} /></span>
      </span>

      <span className="home-lead-meta">{metaLine(game)}</span>

      {counting && (
        <span
          className="countdown home-countdown"
          aria-label={`Starts in ${remaining.days} days, ${remaining.hours} hours, ${remaining.minutes} minutes, and ${remaining.seconds} seconds`}
        >
          {units.map(([key, value, label]) => (
            <span className="countdown-unit" key={key}>
              <span className="countdown-value">{key === 'days' ? value : pad(value)}</span>
              <span className="countdown-label">{label}</span>
            </span>
          ))}
        </span>
      )}

      <span className="home-lead-cta">{ctaWords(game)}</span>
      {/* Under a running countdown this is small print: quiet, one fact at each
          end, so the clock stays the thing that is read. */}
      {when.length > 0 && (
        <span className={`home-lead-when${counting ? ' quiet' : ''}`}>
          {counting ? when.map((part) => <span key={part}>{part}</span>) : sentence(when)}
        </span>
      )}
    </button>
  );
}

/**
 * One game, as a way in rather than a row of facts.
 *
 * The whole card is the button: a card with a button inside it gives a player
 * two targets where they can see one, and the small one is the one that works.
 */
function GameCard({ game, onPick, due = false }) {
  const status = cardStatus(game);
  const score = game.mode === 'challenge' ? metricLabel(game.metrics ?? game.metric) : null;
  const when = sentence(whenParts(game));

  return (
    <button
      type="button"
      className={`home-game${status.tone === 'open' ? ' invite' : ''}`}
      onClick={() => onPick(game.gameId)}
    >
      <span className="home-art"><GameArt game={game} /></span>
      {/* Lifted out of the middle of the meta line. Somebody scanning five
          cards is looking for the live one, and a coloured dot answers that
          faster than a word buried between two middle dots. */}
      <span className={`home-game-status ${status.tone}`}>{status.text}</span>
      {due && <span className="home-buyin-due">Buy-in due</span>}
      <span className="home-game-name">{game.gameName}</span>
      <span className="home-game-meta">{score ?? metaLine(game)}</span>
      {when && <span className="home-game-when">{when}</span>}
    </button>
  );
}

/**
 * What state the event is in, as a dot and a word or two.
 *
 * "Open to join" is its own answer rather than a shade of "not started": an
 * event you could enter and one you are already in are different offers, and
 * the card's border says so too.
 */
function cardStatus(game) {
  if (game.status === 'active') return { text: 'Running', tone: 'live' };
  if (game.status === 'finished') return { text: 'Finished', tone: 'done' };
  if (game.teamId === null && game.joined !== true) return { text: 'Open to join', tone: 'open' };
  if (game.teamId === null && game.joined === true) return { text: 'You are in', tone: 'joined' };
  return { text: 'Not started', tone: 'soon' };
}

/**
 * What pressing the card does, said before it is pressed.
 *
 * Deliberately not the wording on the sign-up screen's own button: this card
 * opens that screen, it does not enter anybody. A label one press short of
 * what it promises is a promise broken.
 */
function ctaWords(game) {
  // "Ranking", not "ladder": #65 renamed it everywhere a challenge says it,
  // and only challenge files were in that rename. This card was saying the
  // old word about the same screen.
  if (game.status === 'finished') return 'See the ranking →';
  if (game.teamId === null && game.joined !== true) return 'Sign up →';
  if (game.status === 'active') return 'Play →';
  return 'Open it →';
}

/**
 * The line under the name: what kind of event it is, in its own words.
 *
 * A challenge says how it is run and what it is scored on, which is what makes
 * two of them different from each other -- "Challenge" is the one thing every
 * challenge card would say identically. A board mode says its mode and the
 * team, which is all there is to say.
 */
function metaLine(game) {
  const parts = game.mode === 'challenge'
    ? [
        game.solo === true ? 'Everyone for themselves'
          : game.solo === false ? 'Teams' : null,
        rankedOn(game),
      ]
    : [modeLabel(game.mode), game.teamName];
  // A challenge whose setup row never arrived has neither, and a card saying
  // nothing at all is worse than one saying only what mode it is.
  return parts.filter(Boolean).join(' · ') || modeLabel(game.mode);
}

/**
 * Where the number comes from.
 *
 * NOT `ranked by <the metric>` for a hiscores event, which is what
 * rankedLabel would answer: the metric is already the gold line above, and
 * naming it twice in two lines says nothing the second time. What a player
 * does not know yet is whether a figure is read for them or typed in by them,
 * and that is the difference these two answers draw.
 *
 * rankedLabel still owns the declared case, so the words for an event with no
 * label set are decided in one place rather than two.
 */
function rankedOn(game) {
  if (!game.rankedBy) return null;
  if (game.rankedBy === 'wom') return 'ranked on the hiscores';
  return `ranked by ${rankedLabel({
    ranked_by: game.rankedBy,
    declared_label: game.declaredLabel,
  })}`;
}

/**
 * How many are in, and the clock: the two facts that decide whether
 * somebody signs up tonight, and the two the cards used to leave out.
 *
 * Both times are nullable and plenty of events never get one, so this is
 * routinely half a line or none at all -- which is why every caller checks
 * before drawing a row for it.
 *
 * `counting` is the lead card with its big countdown showing: the clock
 * part is then the date alone instead of the time left a second time.
 */
function whenParts(game, counting = false) {
  const parts = [];
  if (game.signups > 0) parts.push(`${game.signups} signed up`);
  const clock = clockLine(game, dateWords, Date.now(), counting);
  if (clock) parts.push(clock);
  return parts;
}

function sentence(parts) {
  const line = parts.join(' · ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}
