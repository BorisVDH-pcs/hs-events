/**
 * What the games list MEANS, as opposed to where it comes from.
 *
 * Split from games.js, which it describes, for a plain reason: games.js
 * imports the Supabase client, the client reads `import.meta.env`, and that
 * exists only inside Vite. Anything importing games.js therefore has to be
 * bundled, which puts it out of reach of `scripts/*-selftest.mjs` -- and the
 * rules below are exactly the kind that are worth a test, because they decide
 * what a player sees first and will go quietly wrong if the shape of a row
 * changes. Nothing in here fetches, so nothing in here needs the client.
 */
import { closesAt } from './challenge.js';

/**
 * Split the picker's flat list into the two things Home shows separately.
 *
 * `listMyGames` deliberately mixes three kinds of row — games this player is
 * rostered into, challenges they have entered, and challenges merely open for
 * sign-ups — because the old header dropdown had one list and nowhere to
 * explain itself. On Home there is room to tell them apart, and the
 * difference matters: "the bingo you are playing" and "an event you could
 * enter" are not the same offer, and putting them in one list was the reason
 * `listMyChallenges` needed a paragraph justifying why strangers' events were
 * in a player's own picker at all.
 *
 * `mine` keeps listMyGames' order, which is load-bearing: rostered first so a
 * new event never buries the bingo somebody is mid-way through.
 */
export function groupGames(games, now = Date.now()) {
  const all = games ?? [];
  return {
    // Rostered into, or entered. Yours either way.
    mine: all.filter((g) => g.teamId !== null || g.joined === true),
    // Open, and not entered. An invitation, not a game in progress -- so not
    // one that is over. challenge_list hands an organiser every challenge
    // they run, finished ones included, and they arrived here as "Open to
    // join" with a grey FINISHED on the card (2026-12-15). Nor one whose end
    // time has gone by: nothing closes an event on a clock (no pg_cron), so
    // the status can still say running for a while after it is over.
    open: all.filter((g) => g.teamId === null && g.joined !== true && !isOver(g, now)),
  };
}

/**
 * Over: finished, or past its end time whatever the status still says.
 *
 * The status lags because nothing on the server acts on a clock -- a challenge
 * settles when a browser calls challenge_tick after its end (20261026150000),
 * and until somebody does it still reads `active`. An end time the browser
 * cannot read is no end time, rather than an event closed by NaN.
 */
export function isOver(game, now = Date.now()) {
  if (game?.status === 'finished') return true;
  // A loot event is not over until the last numbers are in.
  const end = Date.parse(closesAt(game?.endsAt, game?.mode === 'challenge' ? game.rankedBy : null) ?? '');
  return !Number.isNaN(end) && end <= now;
}

/**
 * A challenge whose end time has gone by and whose status has not caught up:
 * the ones Home asks the server to close (challenge_tick), so an event ends
 * when its clock says rather than when somebody happens to open it.
 */
export function isOverdueChallenge(game, now = Date.now()) {
  return game?.mode === 'challenge' && game.status !== 'finished' && isOver(game, now);
}

/**
 * The one event Home leads with, and the two lists in the order Home draws
 * them.
 *
 *   1. A game this player is in that is running ("Now playing"). Somebody
 *      mid-way through a bingo opens the app to play it.
 *   2. Otherwise the featured event, theirs or open to join, while it is not
 *      over. Organisers star the event they want everybody to see, and it used
 *      to lose to any game a player was merely in -- an undated test game they
 *      had signed up for included (2026-12-15, HS Leagues).
 *   3. Otherwise their own next game, then the open event starting soonest.
 *
 * `mine` is the player's games still to play (splitFinished's `current`);
 * `open` is groupGames' invitations.
 */
export function pickLead(mine, open, now = Date.now()) {
  // Theirs: running first, then about to run. Within a kind, listMyGames' own
  // order stands -- rostered before entered, newest first -- because a new
  // event must not bury the bingo somebody is mid-way through.
  const ordered = [...(mine ?? [])].sort((a, b) => gameUrgency(a) - gameUrgency(b));
  // Open: soonest first. Every open event is in the same state, so urgency
  // cannot separate two of them and the clock is what does.
  const invites = [...(open ?? [])].sort(bySoonest);

  const running = ordered.find((g) => g.status === 'active' && !isOver(g, now));
  const featured = [...ordered, ...invites].find((g) => g.featured === true && !isOver(g, now));
  const lead = running ?? featured ?? ordered[0] ?? invites[0] ?? null;
  return { lead, ordered, invites };
}

/**
 * Whether a game is worth putting in front of somebody right now.
 *
 * Used to pick the one card Home leads with. 'active' beats everything: it is
 * running and the clock is against them. A game still in setup or placement
 * is next, because it is about to need them. Finished is last -- there is
 * nothing left to do but read the ladder.
 */
export function gameUrgency(game) {
  if (game?.status === 'active') return 0;
  if (game?.status === 'finished') return 2;
  return 1;
}

/**
 * Which of two events a player should be offered first: the one starting
 * soonest.
 *
 * Only ever used on the OPEN list, and only because of what Home leads with.
 * `gameUrgency` ranks a game by what state it is in, which settles the list of
 * games somebody is already playing -- but every open event is in the same
 * state, so urgency cannot tell two of them apart. What separates them is the
 * clock: a sign-up closing on Thursday is more use to somebody tonight than
 * one closing in three weeks.
 *
 * An event with no `starts_at` sorts last rather than first. `starts_at` is
 * nullable (0013) and plenty of events never get one, and a null read as zero
 * would put every undated event ahead of the one actually starting tomorrow.
 * Within the undated, newest first, which is the order the lists already
 * arrive in.
 */
export function bySoonest(a, b) {
  const at = startTime(a);
  const bt = startTime(b);
  if (at !== bt) {
    if (at === null) return 1;
    if (bt === null) return -1;
    return at - bt;
  }
  return new Date(b?.createdAt ?? 0) - new Date(a?.createdAt ?? 0);
}

function startTime(game) {
  if (!game?.startsAt) return null;
  const at = Date.parse(game.startsAt);
  // A date the browser cannot read is the same as no date: undated, last,
  // rather than NaN poisoning every comparison it takes part in.
  return Number.isNaN(at) ? null : at;
}

/**
 * Split a player's own games into the ones still to play and the ones over.
 *
 * Home shows these as two tabs rather than one list. A finished event is not
 * nothing -- the ladder is the whole point of having played it -- but it is
 * done, and a player with a season behind them had to scroll past all of it
 * to reach the bingo running tonight. History is a place to go and look, not
 * something to put in front of somebody who opened the app to play.
 *
 * `finished` comes back newest first. That is `created_at`, not a finish time,
 * because the row has no finish time to sort on: `games` records when an event
 * was made and when it starts, not when it ended. For a history list the two
 * orders only disagree when a short event is created before a long one that
 * ends sooner, which is rare enough to be worth less than another column.
 */
export function splitFinished(games) {
  const all = games ?? [];
  return {
    current: all.filter((g) => g?.status !== 'finished'),
    finished: all
      .filter((g) => g?.status === 'finished')
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
  };
}

/**
 * How long is left, in the two units that matter: "2d 4h", "3h 12m", "8m".
 * Null for no time, an unreadable one, or one that has gone by.
 */
export function timeLeft(iso, now = Date.now()) {
  const at = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(at) || at <= now) return null;
  const min = Math.ceil((at - now) / 60000);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

/**
 * The clock on an event's card: what is left of a running one, how long until
 * the next. When it started is no use to anybody, so a running event with no
 * end time says nothing. `date` writes a Date the way the page does.
 */
export function clockLine(game, date, now = Date.now(), counting = false) {
  if (game?.status === 'finished') return null;
  if (game?.status === 'active') {
    const left = timeLeft(game.endsAt, now);
    if (left) return `ends in ${left}`;
    if (isOver(game, now)) return 'time is up';
    const closing = game.mode === 'challenge' && timeLeft(closesAt(game.endsAt, game.rankedBy), now);
    return closing ? `${closing} to send your final number` : null;
  }
  const at = game?.startsAt ? Date.parse(game.startsAt) : NaN;
  if (Number.isNaN(at)) return null;
  const left = timeLeft(game.startsAt, now);
  if (!left) return 'starting soon';
  // The lead card counts down in big numbers right above this line, so there
  // it is only the date.
  return counting ? date(new Date(at)) : `starts in ${left} · ${date(new Date(at))}`;
}
