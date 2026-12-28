// A practice game of Region Bingo: made-up teams, players and tasks, and a
// stand-in for the server that plays by docs/region-bingo-rules.md. It lives in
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
import { REGIONS, needFor, regionByKey, squaresOf } from './regions.js';
import { tileProgress, unavailableSetOptionIds } from './tileProgress.js';
import { MAX_VALUE, MIN_VALUE } from './millions.js';

const HOUR = 3600000;
/** A practice event runs five days, and is somewhere in the middle of them. */
const LENGTH = 120 * HOUR;
const THRESHOLD = 50;

const drops = (...labels) => labels.map((label) => ({ label }));

// region -> [task, icon, points, what it asks]. What it asks is a number of
// screenshots, or one of the other rules a tile can have, so that each of them
// is somewhere on the map. Sizes differ on purpose: the Wilderness is short of
// content, as the clan said it would be.
const TASKS = {
  misthalin: [
    ['Kill the Giant Mole', 'giant_mole', 3, 2],
    ['Catch 50 shrimps at Draynor', 'fishing_skill', 1, 1],
    ['Varrock easy diary', 'antique_lamp', 2, 1],
    ['Obor kill', 'obor', 1, 1],
    ['Stronghold of Security boots', 'mouldy_doll', 2, 1]],
  asgarnia: [
    ['Kill a Black Knight Titan', 'black_knight_titan', 2, 1],
    ['Craft 100 air runes', 'runecraft_skill', 1, 1],
    ['Bryophyta kill', 'bryophyta', 3, 1],
    ['Win a game in the Burthorpe games room', 'last_man_standing', 1, 1],
    ['10 dragon bones in Taverley', 'prayer_skill', 2, 2]],
  kandarin: [
    ['20 laps of the Seers rooftop', 'agility_skill', 2, 1],
    ['Barbarian Assault: a gamble', 'penance_queen', 3, 1],
    ['Catch a shark at Catherby', 'big_shark', 1, 1],
    ['Kraken kill', 'kraken', 4, 2],
    ['Thermonuclear smoke devil kill', 'thermonuclear_smoke_devil', 3, 1],
    ['Make a gnome cocktail', 'cooking_skill', 1, 1]],
  fremennik: [
    ['A ring from each Dagannoth King', 'dagannoth_rex', 5,
      { completion: 'each_set', options: drops('Berserker ring', 'Archers ring', 'Seers ring') }],
    ['Catch a sapphire glacialis', 'hunter_skill', 1, 1],
    ['Unlock the Lunar spellbook', 'magic_skill', 2, 1],
    ['Vorkath kill', 'vorkath', 4, 2]],
  wilderness: [
    ['10m in Wilderness loot', 'callisto', 4, { completion: 'value', required_evidence: 100 }],
    ['Lap of the Wilderness agility course', 'agility_skill', 1, 1],
    ['Mage Arena cape', 'team_cape_i', 2, 1]],
  morytania: [
    ['Helm and weapon of one Barrows brother', 'dharok_the_wretched', 4,
      { completion: 'one_set',
        options: [
          { label: "Dharok's helm", grp: 'Dharok' }, { label: "Dharok's greataxe", grp: 'Dharok' },
          { label: "Ahrim's hood", grp: 'Ahrim' }, { label: "Ahrim's staff", grp: 'Ahrim' }] }],
    ['Hallowed Sepulchre floor 3', 'ring_of_endurance', 3, 1],
    ['20 gargoyles in the Slayer Tower', 'slayer_skill', 2, 1],
    ['Theatre of Blood completion', 'verzik_vitur', 5, 1],
    ['30 Mort Myre fungi', 'herblore_skill', 1, 1]],
  desert: [
    ['Kalphite Queen kill', 'kalphite_queen', 4, 1],
    ["Pharaoh's sceptre", 'pharaohs_sceptre', 5, 1],
    ['Buy a waterskin in Nardah', 'coins', 1, 1],
    ['50 desert lizards', 'slayer_skill', 1, 1]],
  karamja: [
    ['Fire cape', 'tztok_jad', 5, 1],
    ['20 Brimhaven agility tickets', 'agility_skill', 2, 1],
    ['Cook a karambwan', 'cooking_skill', 1, 1],
    ['TzHaar-Ket-Rak challenge 1', 'obsidian_platebody', 3, 1]],
  tirannwn: [
    ['Zulrah kill', 'zulrah', 4, 1],
    ['Complete the Gauntlet', 'crystalline_hunllef', 4, 1],
    ['5 crystal shards', 'enhanced_crystal_teleport_seed', 1, 1]],
  kourend: [
    ['Wintertodt crate', 'firemaking_skill', 1, 1],
    ['3 points of Chambers drops', 'great_olm', 5,
      { required_evidence: 3,
        options: [{ label: 'Prayer scroll', points: 1 }, { label: 'Dragon claws', points: 2 }, { label: 'Twisted bow', points: 3 }] }],
    ['Lizardman shaman kill', 'slayer_helmet', 2, 1],
    ['100 Tithe Farm points', 'farming_skill', 1, 1],
    ['Sarachnis kill', 'sarachnis', 3, 1]],
  varlamore: [
    ['Fortis Colosseum wave 3', 'sol_heredit', 3, 1],
    ['Hunter Guild rumour', 'hunter_skill', 1, 1],
    ['Two uniques from each Moon', 'blood_moon', 4,
      { completion: 'points_per_set', per_set: 2,
        options: [{ label: 'Blood moon piece', grp: 'Blood Moon' }, { label: 'Blue moon piece', grp: 'Blue Moon' }] }],
    ['Pickpocket a wealthy citizen', 'thieving_skill', 1, 1]],
};

const TEAMS = [
  { id: `${PRACTICE}team-1`, name: 'Lumby Lads', slot: 1, players: ['You', 'Hans', 'Duke Horacio', 'Bob'] },
  { id: `${PRACTICE}team-2`, name: 'Falador Knights', slot: 2, players: ['Sir Amik', 'Squire', 'Doric', 'Wyson'] },
  { id: `${PRACTICE}team-3`, name: 'Canifis Howlers', slot: 3, players: ['Duradel', 'Sbott', 'Malak', 'Roavar'] },
  { id: `${PRACTICE}team-4`, name: 'Hosidius Harvest', slot: 4, players: ['Vannaka', 'Tithe Ted', 'Logava', 'Marisi'] },
];

const TILES = REGIONS.flatMap((r) => TASKS[r.key].map(([name, icon, worth, ask], i) => {
  const id = `${PRACTICE}tile-${r.key}-${i}`;
  const rule = typeof ask === 'number' ? { required_evidence: ask } : ask;
  return {
    id, position: squaresOf(r.key)[i], name, icon, worth, region: r.key,
    completion: 'points', required_evidence: 1, per_set: 1,
    ...rule,
    options: (rule.options ?? []).map((o, n) => ({ id: `${id}-drop-${n}`, points: 1, grp: null, max_times: null, ...o })),
  };
}));
const tileById = new Map(TILES.map((t) => [t.id, t]));
const nameOf = (key) => regionByKey.get(key).name;

/** Where a practice game can start, as a share of the event already played. */
export const STAGES = {
  start: () => 0,
  halfway: (random) => 0.35 + random() * 0.3,
  late: (random) => 0.8 + random() * 0.12,
  random: (random) => 0.12 + random() * 0.75,
};
/** What all teams do together over a whole event. */
const MOVES = 80;

let games = 0;

/**
 * A new practice game, `stage` of the way in (a key of STAGES).
 *
 *   random    () => 0..1, so a test can play the same game twice
 *   urlFor    (file) => something an <img> can show; the file itself is not kept
 */
export function createPractice({ stage = 'random', random = Math.random, urlFor = () => null } = {}) {
  games += 1;
  const any = (list) => list[Math.floor(random() * list.length)];
  const share = STAGES[stage](random);
  const opened0 = Date.now() - share * LENGTH;

  let seq = 0;
  let clock = null; // the made-up time while the past is being written, else null
  const nowIso = () => new Date(clock ?? Date.now()).toISOString();
  const nextId = (what) => `${PRACTICE}${what}-${games}-${++seq}`;

  let game = {
    id: `${PRACTICE}game-${Date.now()}-${games}`, name: 'Practice game', mode: 'regions', status: 'active',
    region_threshold: THRESHOLD, starts_at: new Date(opened0).toISOString(),
    started_at: new Date(opened0).toISOString(), ends_at: new Date(opened0 + LENGTH).toISOString(),
  };
  const unlocks = new Map(TEAMS.map((t) => [t.id, []]));
  const claims = new Map(TEAMS.map((t) => [t.id, new Map()]));
  const urls = {};
  let events = [];
  let evidence = [];
  let marks = [];

  const teamOf = (teamId) => TEAMS.find((t) => t.id === teamId);
  const tilesIn = (key) => TILES.filter((t) => t.region === key);
  const totals = (key) => {
    const total = tilesIn(key).reduce((n, t) => n + t.worth, 0);
    return { tiles: tilesIn(key).length, total, need: needFor(total, game.region_threshold) };
  };
  const claimOf = (teamId, tileId) => claims.get(teamId).get(tileId);
  const isDone = (teamId, tileId) => Boolean(claimOf(teamId, tileId)?.doneAt);
  const done = (teamId) => TILES.filter((t) => isDone(teamId, t.id));
  const pointsOf = (teamId) => done(teamId).reduce((n, t) => n + t.worth, 0);
  const pointsIn = (teamId, key) => done(teamId).filter((t) => t.region === key).reduce((n, t) => n + t.worth, 0);
  const openedBy = (teamId, key) => unlocks.get(teamId).find((u) => u.region === key);
  const funds = (teamId, key) => unlocks.get(teamId).some((u) => u.funded_by === key);
  const complete = (teamId, key) => pointsIn(teamId, key) >= totals(key).need;
  const lockedFor = (teamId) => REGIONS.filter((r) => !openedBy(teamId, r.key)).map((r) => r.key);
  // As the server: counted the same with every region open, when none can be spent.
  const paying = (teamId) => REGIONS.filter((r) => complete(teamId, r.key) && !funds(teamId, r.key)).map((r) => r.key);
  const todo = (teamId) => TILES.filter((t) => openedBy(teamId, t.region) && !isDone(teamId, t.id));

  function push(type, teamId, payload, teamPrivate = false) {
    events = [{
      id: nextId('event'), type, team_id: teamId, created_at: nowIso(), team_private: teamPrivate,
      payload: { mode: 'regions', ...payload },
    }, ...events];
  }

  function mustRun(what) {
    if (game.status !== 'active') throw new Error(`The game is over — ${what}`);
    if (clock === null && Date.parse(game.ends_at) <= Date.now()) throw new Error(`Time is up — ${what}`);
  }

  /** regions_pick */
  function pick(teamId, key, asCaptain = true) {
    mustRun('no more picks');
    if (openedBy(teamId, key)) throw new Error(`Your team already has ${nameOf(key)}`);
    const first = unlocks.get(teamId).length === 0;
    if (first && !asCaptain) throw new Error('Your captain picks your first region');
    const fund = first ? null : paying(teamId)[0] ?? null;
    if (!first && !fund) throw new Error(`No pick yet — reach ${game.region_threshold}% of a region's points first`);
    unlocks.get(teamId).push({ region: key, funded_by: fund, opened_at: nowIso() });
    push('region_opened', teamId, { region: key, region_name: nameOf(key), first, funded_by: fund });
    return { region: key, first, funded_by: fund };
  }

  /** regions_open_tile */
  function openTile(teamId, tileId, by = teamOf(teamId).players[0]) {
    mustRun('no more submissions');
    if (!openedBy(teamId, tileById.get(tileId).region)) throw new Error('Your team has not opened that region yet');
    const mine = claims.get(teamId);
    if (!mine.has(tileId)) {
      mine.set(tileId, { claim_id: nextId('claim'), by, count: 0, points: 0, got: {}, players: [], doneAt: null });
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

  /** add_evidence, for the claim as it stands: { completed } */
  function addEvidence(teamId, tileId, { file = null, optionId = null, amount = null, by = teamOf(teamId).players[0] } = {}) {
    mustRun('no more submissions');
    const t = tileById.get(tileId);
    const claim = claimOf(teamId, tileId);
    if (!claim) throw new Error('No such claim');
    if (claim.doneAt) throw new Error('This tile is already completed');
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
      claim_id: claim.claim_id, position: t.position, tile_name: t.name, uploaded_by_name: by,
      evidence_count: claim.count, required_evidence: t.required_evidence, completion: t.completion,
      option_label: option?.label ?? null, points_awarded: awarded, points_total: claim.points,
      progress: counter(now),
    }, true);
    if (!tileProgress(now).done) return { completed: false };
    finish(teamId, t);
    return { completed: true };
  }

  /** complete_regions_tile */
  function finish(teamId, t) {
    const before = pointsIn(teamId, t.region);
    Object.assign(claimOf(teamId, t.id), { doneAt: nowIso(), order: ++seq });
    marks = marks.filter((m) => m.team !== teamId || m.tile_id !== t.id);
    const after = pointsIn(teamId, t.region);
    const { need } = totals(t.region);
    const where = { region: t.region, region_name: nameOf(t.region), region_points: after, region_need: need };
    push('tile_completed', teamId, { tile_id: t.id, ...where, worth: t.worth, points: pointsOf(teamId) });
    if (after >= need && before < need && !funds(teamId, t.region)) {
      push('region_completed', teamId, {
        ...where, threshold: game.region_threshold, can_pick: lockedFor(teamId).length > 0,
      });
    }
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

  /** Every screenshot a task still needs, sent in one go. */
  function finishTask(teamId, tileId, by = undefined) {
    const t = tileById.get(tileId);
    openTile(teamId, tileId, by);
    while (!isDone(teamId, tileId)) addEvidence(teamId, tileId, { ...nextProof(teamId, t), by });
  }

  const mate = (teamId) => any(teamOf(teamId).players.slice(1));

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
    if (!locked.length || (unlocks.get(teamId).length > 0 && !paying(teamId).length)) return false;
    pick(teamId, any(locked));
    return true;
  }

  /** One thing any team would do: spend a pick, or else finish a task. */
  const move = (teamId) => mateOpens(teamId) || mateFinishes(teamId, false);

  /** `count` moves by all teams together, spread over the time between two moments. */
  function play(count, from, to) {
    for (let i = 0; i < count; i += 1) {
      clock = from + ((i + 1) / (count + 1)) * (to - from);
      // The first four moves are the four first picks.
      const fresh = TEAMS.filter((t) => !unlocks.get(t.id).length);
      const order = [...TEAMS].sort(() => random() - 0.5);
      if (fresh.length) move(any(fresh).id); else order.some((t) => move(t.id));
    }
    clock = null;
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
      needs_start: unlocks.get(t.id).length === 0,
    // A tie goes to whoever got there first.
    })).sort((a, b) => b.points - a.points || a.reached - b.reached || a.slot - b.slot)
      .map((r, i) => ({ ...r, place: i + 1 }));
  }

  /** regions_settle: the result, once the time is up. */
  function settle() {
    if (game.status !== 'active' || Date.parse(game.ends_at) > Date.now()) return;
    const top = standings().find((r) => r.points > 0);
    game = {
      ...game, status: 'finished', ended_at: game.ends_at, ended_reason: 'time_up',
      winner_team_id: top?.team_id ?? null,
    };
    push('game_ended', top?.team_id ?? null, { reason: 'time_up', points: top?.points ?? 0 });
  }

  /** The rest of the event at once: everybody plays on until the time is up. */
  function playToEnd() {
    if (game.status !== 'active') return;
    const from = Date.now();
    const left = Math.max(0, Date.parse(game.ends_at) - from);
    play(Math.ceil((left / LENGTH) * MOVES), from, from + left);
    // Those days are over now, so the whole event moves back by as many.
    const back = (iso) => new Date(Date.parse(iso) - left).toISOString();
    game = {
      ...game, starts_at: back(game.starts_at), started_at: back(game.started_at), ends_at: back(game.ends_at),
    };
    events = events.map((e) => ({ ...e, created_at: back(e.created_at) }));
    evidence = evidence.map((e) => ({ ...e, created_at: back(e.created_at) }));
    for (const list of unlocks.values()) for (const u of list) u.opened_at = back(u.opened_at);
    for (const mine of claims.values()) for (const c of mine.values()) if (c.doneAt) c.doneAt = back(c.doneAt);
    settle();
  }

  /** Brings the end this near, to watch the time run out. */
  function endIn(ms) {
    if (game.status === 'active') game = { ...game, ends_at: new Date(Date.now() + ms).toISOString() };
  }

  /** board_for_me: tiles_for_me and regions_state, for one team. */
  function board(teamId, isCaptain) {
    const all = game.status === 'finished';
    const visible = TILES.filter((t) => all || openedBy(teamId, t.region));
    return {
      tiles: visible.map((t) => row(teamId, t)),
      regions: {
        threshold: game.region_threshold,
        team_id: teamId,
        is_captain: isCaptain,
        needs_start: unlocks.get(teamId).length === 0,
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
    game.status === 'finished' || r.team_id === teamId ? r : { ...r, regions_open: [], regions_complete: [] }));

  /** The feed as a team reads it (regions_event_details for the public rows). */
  const SECRET = ['region', 'region_name', 'region_points', 'region_need', 'funded_by', 'tile_id'];
  const eventsFor = (teamId) => events
    .filter((e) => !e.team_private || e.team_id === teamId)
    .map((e) => (game.status === 'finished' || e.team_id === teamId ? e
      : { ...e, payload: Object.fromEntries(Object.entries(e.payload).filter(([k]) => !SECRET.includes(k))) }));

  /** my_evidence */
  const evidenceFor = (teamId) => {
    const mine = new Set([...claims.get(teamId).values()].map((c) => c.claim_id));
    return evidence.filter((e) => mine.has(e.claim_id));
  };

  /** game_awards */
  function awards(teamId) {
    if (game.status !== 'finished') return [];
    const all = TEAMS.flatMap((t) => done(t.id).map((x) => ({ team: t, tile: x, claim: claimOf(t.id, x.id) })))
      .sort((a, b) => a.claim.order - b.claim.order);
    if (!all.length) return [];
    const me = teamOf(teamId).players[0];
    const award = (key, team, player, rest) => ({
      key, player, mine: team.id === teamId && player === me, team_id: team.id, team: team.name, count: null, tile: null, ...rest,
    });
    const helped = TEAMS.flatMap((team) => team.players.map((player) => ({
      team, player, count: all.filter((d) => d.team === team && d.claim.players.includes(player)).length,
    }))).filter((h) => h.count > 0).sort((a, b) => b.count - a.count);
    const finisher = (d) => d.claim.players.at(-1);
    const last = all.at(-1);
    return [
      ...helped.filter((h) => h.count === helped[0].count).slice(0, 3)
        .map((h) => award('most_helped', h.team, h.player, { count: h.count })),
      award('first_tile', all[0].team, finisher(all[0]), { tile: all[0].tile.name }),
      ...(Date.parse(last.claim.doneAt) >= Date.parse(game.ended_at) - HOUR
        ? [award('last_minute', last.team, finisher(last), { tile: last.tile.name })] : []),
      ...TEAMS.map((t) => helped.find((h) => h.team === t)).filter(Boolean)
        .map((h) => award('team_hero', h.team, h.player, { count: h.count })),
    ];
  }

  /** regions_replay */
  const replay = () => (game.status !== 'finished' ? [] : events
    .filter((e) => e.type === 'region_opened' || e.type === 'tile_completed').reverse()
    .map((e) => ({
      at: e.created_at, team_id: e.team_id, region: e.payload.region,
      worth: e.type === 'tile_completed' ? e.payload.worth : null,
    })));

  clock = opened0;
  push('game_started', null, {});
  clock = null;
  if (share > 0) play(Math.max(TEAMS.length, Math.round(share * MOVES)), opened0, Date.now());

  return {
    teams: TEAMS,
    me: TEAMS[0].id,
    get game() { return game; },
    board, standingsFor, eventsFor, evidenceFor,
    pick, openTile, addEvidence, finishTask, finishRegion, mateFinishes, mateOpens, settle, playToEnd, endIn,
    canOpen: (teamId) => lockedFor(teamId).length > 0 && (!unlocks.get(teamId).length || paying(teamId).length > 0),
    canFinish: (teamId) => todo(teamId).length > 0,

    /** lib/gameServer.js, for one team of this game. */
    serverFor: (teamId) => ({
      uploadEvidence: async ({ claimId, file, optionId, amount }) => {
        const tileId = [...claims.get(teamId)].find(([, c]) => c.claim_id === claimId)?.[0];
        return addEvidence(teamId, tileId, { file, optionId, amount });
      },
      signedUrls: async (paths) => Object.fromEntries(paths.filter((p) => urls[p]).map((p) => [p, urls[p]])),
      evidenceSourcesFor: async () => null,
      tileMarks: async () => marks.filter((m) => m.team === teamId)
        .map((m) => ({ tile_id: m.tile_id, name: m.name, mine: m.name === teamOf(teamId).players[0] })),
      tileMark: async (tileId, on) => {
        const name = teamOf(teamId).players[0];
        marks = marks.filter((m) => !(m.team === teamId && m.tile_id === tileId && m.name === name));
        if (on) marks.push({ team: teamId, tile_id: tileId, name });
      },
      gameAwards: async () => awards(teamId),
      regionsReplay: async () => replay(),
      // The first player of the team on screen is whoever is practising.
      teamRosters: async () => TEAMS.flatMap((t) => t.players.map((name, i) => ({
        team_id: t.id, profile_id: `${t.id}-${i}`, role: i === 0 ? 'captain' : 'member', name,
      }))),
    }),
  };
}
