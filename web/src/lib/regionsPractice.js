// A practice game of Region Bingo: made-up teams and players on a real event's
// tiles (boardFrom) or on made-up ones, and a stand-in for the server that plays by docs/region-bingo-rules.md. It lives in
// memory only (lib/practice.js). The organiser's practice game
// (components/regions/RegionsPractice.jsx) and the harness
// (/preview-regions.html) both run on it.
//
// It answers in the shapes the server does (board_for_me, regions_standings_for,
// the feed, game_awards, regions_replay), so the screens go through the same
// code as in a real event. It is NOT the server: the rules that count are
// supabase/migrations/20261116120100_regions_mode.sql and its smoke test. Pure,
// so scripts/regions-practice-selftest.mjs runs it under plain Node.

import { PRACTICE } from './practice.js';
import { REGION_TASKS, ruleOf } from './practiceTasks.js';
import { HOUR, STAGES, practiceGame, practiceTeams, practiceTile } from './practiceGame.js';
import { fromTenths } from './xpTiles.js';
import { REGIONS, boardProblems, needFor, regionAt, regionByKey, squaresOf } from './regions.js';

export { STAGES };

/** A practice event runs five days, and is somewhere in the middle of them. */
const LENGTH = 120 * HOUR;
const TEAMS = practiceTeams();

const MADE_UP = { name: null, threshold: 50, passive: null, tiles: REGIONS.flatMap((r) => REGION_TASKS[r.key].map(([name, icon, worth, ask], i) => practiceTile(
  `${PRACTICE}tile-${r.key}-${i}`, { position: squaresOf(r.key)[i], name, icon, worth, region: r.key, ...ruleOf(ask) },
))) };

/**
 * A real event's tiles for a practice game, or null while its board is not
 * complete. Copies under practice ids: a real id would get past the guard in
 * lib/practice.js.
 *
 *   game     the event
 *   rows     its tiles (admin_list_tiles)
 *   worths   its points (admin_tile_worths)
 *   counters its tiles that count XP or EHB by themselves (admin_xp_tiles)
 *   loot     its regions whose GP tiles share one total (the same)
 */
export function boardFrom(game, rows, worths, counters = [], loot = []) {
  if (boardProblems(rows).length) return null;
  const counterOn = new Map(counters.map((c) => [c.tile_id, { metric: c.metric, target: Number(c.target) }]));
  for (const { region, dink_min: min } of loot) {
    for (const t of rows) {
      if (t.completion !== 'value' || regionAt(t.position) !== region) continue;
      counterOn.set(t.id, { metric: 'gp', region, target: fromTenths(t.required_evidence), dink_min: min == null ? null : fromTenths(min) });
    }
  }
  const worthAt = new Map(worths.map((w) => [w.position, w.worth]));
  return {
    name: game.name,
    threshold: game.region_threshold,
    passive: game.region_passive ?? null,
    tiles: rows.map((t) => practiceTile(`${PRACTICE}tile-${t.position}`, {
      position: t.position, name: t.name, icon: t.icon, description: t.description,
      completion: t.completion, required_evidence: t.required_evidence, per_set: t.per_set,
      worth: worthAt.get(t.position), region: regionAt(t.position),
      ...(counterOn.has(t.id) && { counter: counterOn.get(t.id) }),
      options: t.options.map(({ id: _real, ...o }) => o),
    })),
  };
}
const nameOf = (key) => regionByKey.get(key).name;

/** What all teams do together over a whole event, for every tile on the board. */
const MOVES_PER_TILE = 1.7;

/**
 * A new practice game, `stage` of the way in (a key of STAGES).
 *
 *   board     a real event's tiles (boardFrom); made-up ones without
 *   random    () => 0..1, so a test can play the same game twice
 *   urlFor    (file) => something an <img> can show; the file itself is not kept
 */
export function createPractice({ stage = 'random', board: played = null, random = Math.random, urlFor = () => null } = {}) {
  const { threshold: THRESHOLD, passive: PASSIVE, tiles: TILES } = played ?? MADE_UP;
  const MOVES = Math.round(TILES.length * MOVES_PER_TILE);
  const unlocks = new Map(TEAMS.map((t) => [t.id, []]));
  // XP, EHB and GP, for the tiles on a count: { metric (countOf), player, amount, at }.
  const gains = new Map(TEAMS.map((t) => [t.id, []]));
  const readAt = new Map();
  const core = practiceGame({
    mode: 'regions', game: { region_threshold: THRESHOLD, region_passive: PASSIVE }, teams: TEAMS, tiles: TILES,
    share: STAGES[stage](random), length: LENGTH, random, urlFor,
    mayOpen: (teamId, tile) => {
      if (!openedBy(teamId, tile.region)) throw new Error('Your team has not opened that region yet');
    },
    onEvidence: (teamId, t, points, by) => { if (t.counter?.metric === 'gp') gain(teamId, countOf(t), fromTenths(points), by); },
    onDone: finish,
    onShift: (back) => { for (const list of unlocks.values()) for (const u of list) u.opened_at = back(u.opened_at); for (const list of gains.values()) for (const g of list) g.at = back(g.at); },
  });
  const { any, mate, you, claimOf, isDone, done, row, nowIso } = core;
  const push = (type, teamId, payload) => core.push(type, teamId, { mode: 'regions', ...payload });

  const tilesIn = (key) => TILES.filter((t) => t.region === key);
  const totals = (key) => {
    const total = tilesIn(key).reduce((n, t) => n + t.worth, 0);
    return { tiles: tilesIn(key).length, total, need: key === PASSIVE ? null : needFor(total, THRESHOLD) };
  };
  const pointsOf = (teamId) => done(teamId).reduce((n, t) => n + t.worth, 0);
  const pointsIn = (teamId, key) => done(teamId).filter((t) => t.region === key).reduce((n, t) => n + t.worth, 0);
  const openedBy = (teamId, key) => unlocks.get(teamId).find((u) => u.region === key);
  const funds = (teamId, key) => unlocks.get(teamId).some((u) => u.funded_by === key);
  const complete = (teamId, key) => key !== PASSIVE && pointsIn(teamId, key) >= totals(key).need;
  /** Whether the team has picked a region yet; the one everybody has is no pick. */
  const picked = (teamId) => unlocks.get(teamId).some((u) => u.region !== PASSIVE);
  const lockedFor = (teamId) => REGIONS.filter((r) => !openedBy(teamId, r.key)).map((r) => r.key);
  // As the server: counted the same with every region open, when none can be spent.
  const paying = (teamId) => REGIONS.filter((r) => complete(teamId, r.key) && !funds(teamId, r.key)).map((r) => r.key);
  const todo = (teamId) => TILES.filter((t) => openedBy(teamId, t.region) && !isDone(teamId, t.id));

  /** What a tile counts. A GP total is a region's own. */
  const countOf = (t) => t.counter && (t.counter.metric === 'gp' ? `gp ${t.counter.region}` : t.counter.metric);

  /** xp_counts, for one tile: what the team gained since it opened the region. */
  function counterOf(teamId, t) {
    const since = openedBy(teamId, t.region)?.opened_at;
    const by = new Map();
    for (const g of since ? gains.get(teamId) : []) {
      if (g.metric === countOf(t) && g.at >= since) by.set(g.player, (by.get(g.player) ?? 0) + g.amount);
    }
    const players = [...by].map(([name, gained]) => ({ name, gained })).sort((a, b) => b.gained - a.gained);
    return { ...t.counter, gained: players.reduce((n, p) => n + p.gained, 0), waiting: 0, players };
  }

  /** Somebody gains XP or EHB. Every tile that has its target now completes itself. */
  function gain(teamId, metric, amount, player) {
    core.mustRun('nothing counts any more');
    gains.get(teamId).push({ metric, player, amount: Math.ceil(amount), at: nowIso() });
    todo(teamId).filter((t) => countOf(t) === metric)
      .sort((a, b) => a.counter.target - b.counter.target)
      .forEach((t) => {
        const c = counterOf(teamId, t);
        if (c.gained >= t.counter.target) core.complete(teamId, t.id, [...c.players.map((p) => p.name).filter((n) => n !== player), player]);
      });
  }
  /** Part of what a tile asks for. */
  const gainSome = (teamId, tileId, player = you(teamId)) => {
    const t = core.tileById.get(tileId);
    const some = t.counter.target * (0.05 + random() * 0.1);
    // GP is handed in by the tenth of a million.
    gain(teamId, countOf(t), t.counter.metric === 'gp' ? fromTenths(Math.ceil(some / fromTenths(1))) : some, player);
  };
  const counting = (teamId) => todo(teamId).filter((t) => t.counter);
  function mateGains(teamId) {
    const some = counting(teamId);
    if (some.length) gainSome(teamId, any(some).id, mate(teamId));
  }

  /** All a tile still needs: screenshots, or the XP. */
  function finishTask(teamId, tileId, by = undefined) {
    const t = core.tileById.get(tileId);
    if (!t.counter) return core.finishTask(teamId, tileId, by);
    // Another tile on the same count may have finished it already.
    if (isDone(teamId, tileId)) return null;
    if (!openedBy(teamId, t.region)) throw new Error('Your team has not opened that region yet');
    return gain(teamId, countOf(t), t.counter.target - counterOf(teamId, t).gained, by ?? you(teamId));
  }

  /** regions_pick */
  function pick(teamId, key, asCaptain = true) {
    core.mustRun('no more picks');
    if (openedBy(teamId, key)) throw new Error(`Your team already has ${nameOf(key)}`);
    const first = !picked(teamId);
    if (first && !asCaptain) throw new Error('Your captain picks your first region');
    const fund = first ? null : paying(teamId)[0] ?? null;
    if (!first && !fund) throw new Error(`No pick yet — reach ${THRESHOLD}% of a region's points first`);
    unlocks.get(teamId).push({ region: key, funded_by: fund, opened_at: nowIso() });
    push('region_opened', teamId, { region: key, region_name: nameOf(key), first, funded_by: fund });
    return { region: key, first, funded_by: fund };
  }

  /** complete_regions_tile */
  function finish(teamId, t) {
    const after = pointsIn(teamId, t.region);
    const before = after - t.worth;
    const { need } = totals(t.region);
    const where = { region: t.region, region_name: nameOf(t.region), region_points: after, region_need: need };
    push('tile_completed', teamId, { tile_id: t.id, ...where, worth: t.worth, points: pointsOf(teamId) });
    if (need !== null && after >= need && before < need && !funds(teamId, t.region)) {
      push('region_completed', teamId, {
        ...where, threshold: THRESHOLD, can_pick: lockedFor(teamId).length > 0,
      });
    }
  }

  /** Somebody else on a team finishes a task, the smallest there is or any. */
  function mateFinishes(teamId, smallest = true) {
    const open = todo(teamId);
    if (!open.length) return false;
    finishTask(teamId, (smallest ? open.reduce((a, b) => (b.worth < a.worth ? b : a)) : any(open)).id, mate(teamId));
    return true;
  }

  /** You finish all that is left of one of your regions, the one with the least to go. */
  function finishRegion(teamId) {
    const left = new Map();
    for (const t of todo(teamId)) left.set(t.region, (left.get(t.region) ?? 0) + t.worth);
    if (!left.size) return null;
    const [key] = [...left].reduce((a, b) => (b[1] < a[1] ? b : a));
    for (const t of todo(teamId)) if (t.region === key) finishTask(teamId, t.id);
    return key;
  }

  /** Somebody else on a team opens a region, where it may. */
  function mateOpens(teamId) {
    const locked = lockedFor(teamId);
    if (!locked.length || (picked(teamId) && !paying(teamId).length)) return false;
    pick(teamId, any(locked));
    return true;
  }

  /** A teammate hands in one of several, for a task in an opened region. */
  const several = (teamId) => todo(teamId).filter((t) => !t.counter && core.needsMore(teamId, t));
  function mateHandsIn(teamId) {
    const some = several(teamId);
    if (some.length) core.handInOne(teamId, any(some).id, mate(teamId));
  }

  /** A team plays its way to first place at once, regions and all. */
  function takeLead(teamId) {
    while (!leads(teamId) && (mateFinishes(teamId, false) || mateOpens(teamId)));
  }
  const leads = (teamId) => standings()[0].team_id === teamId && pointsOf(teamId) > 0;

  /** One thing any team would do: spend a pick, or else finish a task. XP comes bit by bit. */
  function move(teamId) {
    if (mateOpens(teamId)) return true;
    const open = todo(teamId);
    if (!open.length) return false;
    const t = any(open);
    if (t.counter) gainSome(teamId, t.id, mate(teamId)); else finishTask(teamId, t.id, mate(teamId));
    return true;
  }

  /** A move by one of the teams. The first four are the four first picks. */
  function someTeam() {
    const fresh = TEAMS.filter((t) => !picked(t.id));
    if (fresh.length) move(any(fresh).id); else [...TEAMS].sort(() => random() - 0.5).some((t) => move(t.id));
    if (TILES.some((t) => t.counter)) for (const t of TEAMS) if (random() < 0.15) mateGains(t.id);
  }

  /** regions_standings */
  function standings() {
    const last = (id) => Math.max(0, ...done(id).map((t) => claimOf(id, t.id).order));
    return TEAMS.map((t) => ({
      team_id: t.id, team_name: t.name, slot: t.slot,
      points: pointsOf(t.id),
      tiles_completed: done(t.id).length,
      reached: last(t.id),
      regions_open: unlocks.get(t.id).map((u) => u.region),
      regions_complete: REGIONS.filter((r) => complete(t.id, r.key)).map((r) => r.key),
      picks: paying(t.id).length,
      needs_start: !picked(t.id),
    // A tie goes to whoever got there first.
    })).sort((a, b) => b.points - a.points || a.reached - b.reached || a.slot - b.slot)
      .map((r, i) => ({ ...r, place: i + 1 }));
  }

  /** regions_settle: the result, once the time is up. */
  function settle() {
    if (!core.timeIsUp()) return;
    const top = standings().find((r) => r.points > 0);
    core.end('time_up', top?.team_id, 'game_ended', { mode: 'regions', points: top?.points ?? 0 });
  }

  /** The rest of the event at once: everybody plays on until the time is up. */
  function playToEnd() {
    if (core.game.status !== 'active') return;
    const left = Math.max(0, Date.parse(core.game.ends_at) - Date.now());
    core.playOn(left, Math.ceil((left / LENGTH) * MOVES), someTeam);
    settle();
  }

  /** board_for_me: tiles_for_me and regions_state, for one team. */
  function board(teamId, isCaptain) {
    const all = core.game.status === 'finished';
    const visible = TILES.filter((t) => all || openedBy(teamId, t.region));
    return {
      tiles: visible.map((t) => {
        if (!t.counter) return row(teamId, t);
        const counter = counterOf(teamId, t);
        return { ...row(teamId, t), counter, ...(counter.metric === 'gp' && { evidence_points: counter.gained / fromTenths(1) }) };
      }),
      regions: {
        threshold: THRESHOLD,
        passive: PASSIVE,
        team_id: teamId,
        is_captain: isCaptain,
        needs_start: !picked(teamId),
        picks: paying(teamId).length,
        regions: REGIONS.map((r) => {
          const u = openedBy(teamId, r.key);
          if (!u && !all) return { key: r.key, opened: false };
          return {
            key: r.key, opened: Boolean(u), opened_at: u?.opened_at ?? null, funded_by: u?.funded_by ?? null,
            complete: complete(teamId, r.key), funds: funds(teamId, r.key), points: pointsIn(teamId, r.key),
            ...totals(r.key),
          };
        }),
        worth: Object.fromEntries(visible.map((t) => [String(t.position), t.worth])),
      },
    };
  }

  /** regions_standings_for: another team's regions are secret until the end. */
  const standingsFor = (teamId) => standings().map((r) => (
    core.game.status === 'finished' || r.team_id === teamId ? r : { ...r, regions_open: [], regions_complete: [] }));

  /** The feed as a team reads it (regions_event_details for the public rows). */
  const SECRET = ['region', 'region_name', 'region_points', 'region_need', 'funded_by', 'tile_id'];
  const eventsFor = (teamId) => core.eventsFor(teamId)
    .map((e) => (core.game.status === 'finished' || e.team_id === teamId ? e
      : { ...e, payload: Object.fromEntries(Object.entries(e.payload).filter(([k]) => !SECRET.includes(k))) }));

  /** regions_replay */
  const replay = () => (core.game.status !== 'finished' ? [] : core.allEvents()
    .filter((e) => e.type === 'region_opened' || e.type === 'tile_completed').reverse()
    .map((e) => ({
      at: e.created_at, team_id: e.team_id, region: e.payload.region,
      worth: e.type === 'tile_completed' ? e.payload.worth : null,
    })));

  // start_game: the region everybody has is open at once, with no line of its own.
  core.at(core.opened0, () => {
    push('game_started', null, PASSIVE ? { passive_name: nameOf(PASSIVE) } : {});
    if (PASSIVE) for (const list of unlocks.values()) list.push({ region: PASSIVE, funded_by: null, opened_at: nowIso() });
  });
  if (stage !== 'start') {
    core.play(Math.max(TEAMS.length, Math.round(((Date.now() - core.opened0) / LENGTH) * MOVES)), core.opened0, Date.now(), someTeam);
  }

  return {
    ...core,
    get game() { return core.game; },
    teams: TEAMS,
    me: TEAMS[0].id,
    board, standingsFor, eventsFor,
    pick, finishTask, gainSome, mateGains, finishRegion, mateFinishes, mateOpens, mateHandsIn, takeLead, leads, settle, playToEnd,
    canOpen: (teamId) => lockedFor(teamId).length > 0 && (!picked(teamId) || paying(teamId).length > 0),
    canHandIn: (teamId) => several(teamId).length > 0,
    canGain: (teamId) => counting(teamId).length > 0,
    counts: TILES.some((t) => t.counter),
    canFinish: (teamId) => todo(teamId).length > 0,

    /** lib/gameServer.js, for one team of this game. */
    serverFor: (teamId) => ({
      ...core.serverFor(teamId),
      regionsReplay: async () => replay(),
      // The counts are on the board already, so that a press shows at once.
      regionsXp: async () => ({
        tiles: [],
        me: [{ rsn: you(teamId), problem: null }],
        team: { accounts: 1, asking: 0, read_at: readAt.get(teamId) ?? new Date(Date.now() - HOUR).toISOString() },
      }),
      // Reading the XP finds some, or the button would seem to do nothing.
      regionsXpUpdateTeam: async () => {
        readAt.set(teamId, nowIso());
        const one = new Map(counting(teamId).filter((t) => t.counter.metric !== 'gp').map((t) => [t.counter.metric, t.id]));
        for (const id of one.values()) gainSome(teamId, id);
        return 1;
      },
    }),
  };
}
