// What every practice game is made of: teams, a clock, the feed, and tiles that
// screenshots are handed in for. Each game's own rules go on top:
// regionsPractice.js, bingoPractice.js, snakesPractice.js, battleshipsPractice.js.
//
// It answers in the shapes the server does, so the screens go through the same
// code as in a real event. It is NOT the server: the rules that count are the
// migrations and their smoke tests. Everything lives in memory only
// (lib/practice.js). Pure, so the self-tests run it under plain Node.

import { PRACTICE } from './practice.js';
import { tileProgress, unavailableSetOptionIds } from './tileProgress.js';
import { MAX_VALUE, MIN_VALUE } from './millions.js';

export const HOUR = 3600000;

/** Where a practice game can start, as a share of the event already played. */
export const STAGES = {
  start: () => 0,
  halfway: (random) => 0.35 + random() * 0.3,
  late: (random) => 0.8 + random() * 0.12,
  random: (random) => 0.12 + random() * 0.75,
};

const ROSTERS = [
  ['Lumby Lads', 'You', 'Hans', 'Duke Horacio', 'Bob'],
  ['Falador Knights', 'Sir Amik', 'Squire', 'Doric', 'Wyson'],
  ['Canifis Howlers', 'Duradel', 'Sbott', 'Malak', 'Roavar'],
  ['Hosidius Harvest', 'Vannaka', 'Tithe Ted', 'Logava', 'Marisi'],
];
/** The first `count` made-up teams. The first player of the first one is whoever is practising. */
export const practiceTeams = (count = 4) => ROSTERS.slice(0, count).map(([name, ...players], i) => ({
  id: `${PRACTICE}team-${i + 1}`, name, slot: i + 1, players,
}));

/** A tile as the games keep it, from a task (practiceTasks.js) and its place on the board. */
export function practiceTile(id, { options = [], ...task }) {
  return {
    id, completion: 'points', required_evidence: 1, per_set: 1, ...task,
    options: options.map((o, n) => ({ id: `${id}-drop-${n}`, points: 1, grp: null, max_times: null, ...o })),
  };
}

let games = 0;

/**
 *   game      the game's own columns, on top of the ones every game has
 *   share     how much of `length` has been played already
 *   urlFor    (file, tile name) => something an <img> can show; the file itself is not kept
 *   mayOpen   (teamId, tile) throws when the team may not work on that tile now
 *   onDone    (teamId, tile, claim) a tile was finished; what it returns goes into the answer
 *   onShift   (back) the whole event moved back in time: back(iso) for any time kept outside
 */
export function practiceGame({
  mode, game: columns = {}, teams, tiles, share, length, timed = true, random, urlFor = () => null,
  mayOpen = () => {}, onDone = () => {}, onShift = () => {},
}) {
  games += 1;
  const number = games;
  const tileById = new Map(tiles.map((t) => [t.id, t]));
  const opened0 = Date.now() - share * length;

  let seq = 0;
  let clock = null; // the made-up time while the past is being written, else null
  const nowMs = () => clock ?? Date.now();
  const nowIso = () => new Date(nowMs()).toISOString();
  const nextId = (what) => `${PRACTICE}${what}-${number}-${++seq}`;
  const nextOrder = () => ++seq;

  let game = {
    id: `${PRACTICE}game-${Date.now()}-${number}`, name: 'Practice game', mode, status: 'active',
    starts_at: new Date(opened0).toISOString(), started_at: new Date(opened0).toISOString(),
    ends_at: timed ? new Date(opened0 + length).toISOString() : null,
    winner_team_id: null, ended_reason: null, ended_at: null,
    ...columns,
  };
  const claims = new Map(teams.map((t) => [t.id, new Map()]));
  const urls = {};
  let events = [];
  let evidence = [];
  let marks = [];
  const listeners = new Set();

  const any = (list) => list[Math.floor(random() * list.length)];
  const teamOf = (teamId) => teams.find((t) => t.id === teamId);
  const claimOf = (teamId, tileId) => claims.get(teamId).get(tileId);
  const isDone = (teamId, tileId) => Boolean(claimOf(teamId, tileId)?.doneAt);
  const done = (teamId) => tiles.filter((t) => isDone(teamId, t.id));
  const you = (teamId) => teamOf(teamId).players[0];
  const mate = (teamId) => any(teamOf(teamId).players.slice(1));

  function push(type, teamId, payload = {}, teamPrivate = false) {
    const e = { id: nextId('event'), type, team_id: teamId, created_at: nowIso(), team_private: teamPrivate, payload };
    events = [e, ...events];
    for (const fn of [...listeners]) fn(e, clock !== null);
  }

  function mustRun(what) {
    if (game.status !== 'active') throw new Error(`The game is over — ${what}`);
    if (clock === null && game.ends_at && Date.parse(game.ends_at) <= Date.now()) throw new Error(`Time is up — ${what}`);
  }

  function openTile(teamId, tileId, by = you(teamId)) {
    mustRun('no more submissions');
    mayOpen(teamId, tileById.get(tileId));
    const mine = claims.get(teamId);
    if (!mine.has(tileId)) {
      mine.set(tileId, {
        claim_id: nextId('claim'), by, openedAt: nowIso(), count: 0, points: 0, got: {}, players: [], doneAt: null,
      });
    }
    return mine.get(tileId).claim_id;
  }

  /** A tile as tiles_for_me sends it to a team. */
  function row(teamId, t) {
    const c = claimOf(teamId, t.id);
    const { worth: _worth, region: _region, ...tile } = t;
    return {
      ...tile,
      options: t.options.map((o) => ({ ...o, got: c?.got[o.id] ?? 0, taken: Boolean(c?.got[o.id]) })),
      claim_id: c?.claim_id ?? null,
      claim_status: c?.doneAt ? 'completed' : c ? 'active' : null,
      evidence_count: c?.count ?? 0,
      evidence_points: c?.points ?? 0,
      claimed_by_name: c?.by ?? null,
    };
  }

  /** claim_progress: the counter a feed line carries, in the server's units. */
  function counter(tile) {
    const { rule, unit, have, need } = tileProgress(tile);
    if (rule === 'value') return { unit: 'value', have: tile.evidence_points, need: tile.required_evidence };
    if (rule === 'one_set') return { unit: 'best_set', have, need };
    if (rule === 'points') return { unit: tile.options.length ? 'points' : 'evidence', have, need };
    return { unit: unit === 'Items' ? 'items' : unit === 'Points' ? 'points' : 'sets', have, need };
  }

  /** add_evidence, for the claim as it stands: { completed } and whatever onDone adds. */
  function addEvidence(teamId, tileId, { file = null, optionId = null, amount = null, by = you(teamId) } = {}) {
    mustRun('no more submissions');
    const t = tileById.get(tileId);
    const claim = claimOf(teamId, tileId);
    if (!claim) throw new Error('No such claim');
    if (claim.doneAt) throw new Error('This tile is already completed');
    mayOpen(teamId, t);
    const option = t.options.find((o) => o.id === optionId) ?? null;
    if (t.options.length && !option) throw new Error('Say which drop this screenshot shows');
    if (option && unavailableSetOptionIds(row(teamId, t)).has(option.id)) throw new Error('That drop has already been handed in');
    if (t.completion === 'value' && !(amount >= MIN_VALUE && amount <= MAX_VALUE)) throw new Error('Say what the drop was worth');

    const awarded = t.completion === 'value' ? amount
      : option && !['one_set', 'each_set'].includes(t.completion) ? option.points : 1;
    claim.count += 1;
    claim.points += awarded;
    if (option) claim.got[option.id] = (claim.got[option.id] ?? 0) + 1;
    claim.players.push(by);

    const path = nextId('shot');
    urls[path] = urlFor(file, t.name);
    evidence = [{
      id: nextId('evidence'), claim_id: claim.claim_id, storage_path: path,
      uploaded_by_name: by, created_at: nowIso(), points: awarded,
    }, ...evidence];
    const now = row(teamId, t);
    push('evidence_submitted', teamId, {
      mode, claim_id: claim.claim_id, position: t.position, tile_name: t.name, uploaded_by_name: by,
      evidence_count: claim.count, required_evidence: t.required_evidence, completion: t.completion,
      option_label: option?.label ?? null, points_awarded: awarded, points_total: claim.points,
      progress: counter(now),
    }, true);
    if (!tileProgress(now).done) return { completed: false };
    Object.assign(claim, { doneAt: nowIso(), order: nextOrder() });
    marks = marks.filter((m) => m.team !== teamId || m.tile_id !== t.id);
    return { completed: true, ...onDone(teamId, t, claim) };
  }

  /** The next screenshot that brings a tile closer to done. */
  function nextProof(teamId, t) {
    const now = row(teamId, t);
    if (t.completion === 'value') return { amount: Math.min(MAX_VALUE, Math.max(MIN_VALUE, t.required_evidence - now.evidence_points)) };
    const spent = unavailableSetOptionIds(now);
    const free = now.options.filter((o) => !spent.has(o.id));
    // A set already begun first, or Barrows pieces would come from every brother.
    const begun = free.find((o) => o.grp && now.options.some((x) => x.grp === o.grp && x.taken));
    return { optionId: (begun ?? free[0])?.id ?? null };
  }

  /** One screenshot more, for a tile that needs several, so that it is not done yet. */
  function handInOne(teamId, tileId, by = undefined) {
    openTile(teamId, tileId, by);
    return addEvidence(teamId, tileId, { ...nextProof(teamId, tileById.get(tileId)), by });
  }
  /** Whether one more leaves it open. */
  function needsMore(teamId, t) {
    const { rule, have, need } = tileProgress(row(teamId, t));
    return !isDone(teamId, t.id) && rule !== 'value' && need - have > 1;
  }

  /** Every screenshot a tile still needs, sent in one go. Answers what the last one did. */
  function finishTask(teamId, tileId, by = undefined) {
    const t = tileById.get(tileId);
    openTile(teamId, tileId, by);
    let last = null;
    while (!isDone(teamId, tileId)) last = addEvidence(teamId, tileId, { ...nextProof(teamId, t), by });
    return last;
  }

  /** A tile that needs no screenshots is done: by these players, the last of them the one who finished it. */
  function complete(teamId, tileId, players) {
    openTile(teamId, tileId, null);
    const claim = claimOf(teamId, tileId);
    claim.players.push(...players);
    Object.assign(claim, { doneAt: nowIso(), order: nextOrder() });
    marks = marks.filter((m) => m.team !== teamId || m.tile_id !== tileId);
    return { completed: true, ...onDone(teamId, tileById.get(tileId), claim) };
  }

  /** `count` steps spread over the time between two moments, until the game is over. Answers when it stopped. */
  function play(count, from, to, step) {
    for (let i = 0; i < count && game.status === 'active'; i += 1) {
      clock = from + ((i + 1) / (count + 1)) * (to - from);
      step(i);
    }
    const stopped = game.status === 'active' ? to : clock;
    clock = null;
    return stopped;
  }

  /** The time ahead at once: `ms` of it, or less when that ends the game. */
  function playOn(ms, count, step) {
    const from = Date.now();
    const gone = play(count, from, from + ms, step) - from;
    // That time is over now, so the whole event moves back by as much.
    const back = (iso) => (iso ? new Date(Date.parse(iso) - gone).toISOString() : iso);
    game = {
      ...game, starts_at: back(game.starts_at), started_at: back(game.started_at),
      ends_at: back(game.ends_at), ended_at: back(game.ended_at),
    };
    events = events.map((e) => ({ ...e, created_at: back(e.created_at) }));
    evidence = evidence.map((e) => ({ ...e, created_at: back(e.created_at) }));
    for (const mine of claims.values()) {
      for (const c of mine.values()) Object.assign(c, { openedAt: back(c.openedAt), doneAt: back(c.doneAt) });
    }
    onShift(back);
  }

  /** The game is over. A result by the clock is from the moment the time was up. */
  function end(reason, winnerId, type = 'game_ended', payload = {}) {
    game = {
      ...game, status: 'finished', winner_team_id: winnerId ?? null, ended_reason: reason,
      ended_at: reason === 'time_up' ? game.ends_at : nowIso(),
    };
    push(type, winnerId ?? null, { reason, ...payload });
  }

  const timeIsUp = () => game.status === 'active' && Boolean(game.ends_at) && Date.parse(game.ends_at) <= Date.now();

  /** my_evidence */
  const evidenceFor = (teamId) => {
    const mine = new Set([...claims.get(teamId).values()].map((c) => c.claim_id));
    return evidence.filter((e) => mine.has(e.claim_id));
  };

  /** The feed as a team reads it. */
  const eventsFor = (teamId) => events.filter((e) => !e.team_private || e.team_id === teamId);

  /** game_awards */
  function awards(teamId) {
    if (game.status !== 'finished') return [];
    const all = teams.flatMap((t) => done(t.id).map((x) => ({ team: t, tile: x, claim: claimOf(t.id, x.id) })))
      // The water around a sunk ship is nobody's work.
      .filter((d) => d.claim.players.length)
      .sort((a, b) => a.claim.order - b.claim.order);
    if (!all.length) return [];
    const award = (key, team, player, rest) => ({
      key, player, mine: team.id === teamId && player === you(teamId), team_id: team.id, team: team.name,
      count: null, tile: null, ...rest,
    });
    const helped = teams.flatMap((team) => team.players.map((player) => ({
      team, player, count: all.filter((d) => d.team === team && d.claim.players.includes(player)).length,
    }))).filter((h) => h.count > 0).sort((a, b) => b.count - a.count);
    const finisher = (d) => d.claim.players.at(-1);
    const last = all.at(-1);
    const lastKey = game.ended_reason === 'time_up'
      ? Date.parse(last.claim.doneAt) >= Date.parse(game.ended_at) - HOUR && 'last_minute'
      : last.team.id === game.winner_team_id && 'winning_tile';
    return [
      ...helped.filter((h) => h.count === helped[0].count).slice(0, 3)
        .map((h) => award('most_helped', h.team, h.player, { count: h.count })),
      award('first_tile', all[0].team, finisher(all[0]), { tile: all[0].tile.name }),
      ...(lastKey ? [award(lastKey, last.team, finisher(last), { tile: last.tile.name })] : []),
      ...teams.map((t) => helped.find((h) => h.team === t)).filter(Boolean)
        .map((h) => award('team_hero', h.team, h.player, { count: h.count })),
    ];
  }

  return {
    number, opened0, tileById, claims,
    get game() { return game; },
    set game(next) { game = next; },
    allEvents: () => events,
    any, mate, you, teamOf, claimOf, isDone, done, nowIso, nowMs, nextId, nextOrder,
    handInOne, needsMore, complete,
    push, mustRun, openTile, row, addEvidence, finishTask, play, playOn, end, timeIsUp,
    evidenceFor, eventsFor,

    /** Write something down as if it happened at `ms`. */
    at(ms, fn) { clock = ms; fn(); clock = null; },

    /** Brings the end this near, to watch the time run out. */
    endIn(ms) { if (game.status === 'active') game = { ...game, ends_at: new Date(Date.now() + ms).toISOString() }; },

    /** fn(row, past) for all that is written from now on; `past` when time is skipped, so nobody sees it happen. */
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    /** The part of lib/gameServer.js that is the same in every game. */
    serverFor: (teamId) => ({
      uploadEvidence: async ({ claimId, file, optionId, amount }) => {
        const tileId = [...claims.get(teamId)].find(([, c]) => c.claim_id === claimId)?.[0];
        return addEvidence(teamId, tileId, { file, optionId, amount });
      },
      signedUrls: async (paths) => Object.fromEntries(paths.filter((p) => urls[p]).map((p) => [p, urls[p]])),
      evidenceSourcesFor: async () => null,
      tileMarks: async () => marks.filter((m) => m.team === teamId)
        .map((m) => ({ tile_id: m.tile_id, name: m.name, mine: m.name === you(teamId) })),
      tileMark: async (tileId, on) => {
        const name = you(teamId);
        marks = marks.filter((m) => !(m.team === teamId && m.tile_id === tileId && m.name === name));
        if (on) marks.push({ team: teamId, tile_id: tileId, name });
      },
      renameTeam: async (id, name) => {
        const team = teamOf(id);
        push('team_renamed', id, { old_name: team.name, new_name: name });
        team.name = name;
        return name;
      },
      gameAwards: async () => awards(teamId),
      replayEvents: async (_gameId, types) => events.filter((e) => types.includes(e.type)).reverse(),
      // The first player of the team on screen is whoever is practising.
      teamRosters: async () => teams.flatMap((t) => t.players.map((name, i) => ({
        team_id: t.id, profile_id: `${t.id}-${i}`, role: i === 0 ? 'captain' : 'member', name,
      }))),
    }),
  };
}
