import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CLOCK_TICK_MS, MAX_EVIDENCE, MAX_FIGURE, METRIC_GROUPS, RAIDS, WOM_METRICS,
  WOM_PULSE_MS,
  challengeEventText, closesAt, figureLabel, figureToStored, isKnownMetric, metricIcon,
  metricInitials, metricLabel, metricsLabel, rankedLabel, searchMetrics,
  setupMetrics, storedToInput,
  regionWomUrl, womCompetitionUrl, womDeletionState, womDeletionsPoll, womLabel, womLeftByDelete,
} from '../src/lib/challenge.js';
import { ICONS } from '../src/lib/icons.js';
import { PER_MILLION } from '../src/lib/millions.js';

// ---- What a player types, and what is stored ----
//
// `gp` is kept in tenths of a million, the unit value tiles already use, so
// every one of these is a number the database would hold.

assert.equal(figureToStored('250', 'gp'), 2500, '250m is 2500 tenths');
assert.equal(figureToStored('0.5', 'gp'), 5, 'half a million is 5');
assert.equal(figureToStored('0,5', 'gp'), 5, 'a decimal comma is a decimal point');
assert.equal(figureToStored('1250.5', 'gp'), 12505, 'past a value tile’s 1000m ceiling');
assert.equal(figureToStored('0', 'gp'), 0, 'nothing is a figure too');

// Refused rather than rounded: a number quietly turned into a different number
// is worse than a box that will not take it.
assert.equal(figureToStored('0.55', 'gp'), null, 'two decimals are refused');
assert.equal(figureToStored('', 'gp'), null);
assert.equal(figureToStored('   ', 'gp'), null);
assert.equal(figureToStored('-5', 'gp'), null, 'negative is not a figure');
assert.equal(figureToStored('lots', 'gp'), null);
assert.equal(figureToStored('1e6', 'gp'), null);

assert.equal(figureToStored('12', 'count'), 12);
assert.equal(figureToStored('012', 'count'), 12);
assert.equal(figureToStored('12.5', 'count'), null, 'a count is whole');
assert.equal(figureToStored('12', null), 12, 'no unit reads as a count');

// Round trips: what is stored goes back into the box as what was typed.
for (const [text, unit] of [['250', 'gp'], ['0.5', 'gp'], ['12', 'count']]) {
  assert.equal(storedToInput(figureToStored(text, unit), unit), text,
    `${text} (${unit}) round-trips`);
}
assert.equal(storedToInput(null, 'gp'), '', 'nothing declared leaves the box empty');
assert.equal(storedToInput(undefined, 'count'), '');

// ---- On screen ----

assert.equal(figureLabel(2500, 'gp'), '250m');
assert.equal(figureLabel(5, 'gp'), '0.5m');
assert.equal(figureLabel(null, 'gp'), '—', 'no figure is a dash, never a zero');
assert.equal(figureLabel(0, 'gp'), '0m', 'a declared zero is a zero, not a dash');
assert.equal(womLabel(null), '—');
assert.equal(womLabel(0), '0');

assert.equal(metricLabel('clue_scrolls_all'), 'Clues — all tiers');
assert.equal(metricLabel('some_boss_added_next_month'), 'some boss added next month',
  'a metric this file has never heard of still reads as words');
assert.equal(metricLabel(null), null);
assert.equal(new Set(WOM_METRICS.map((m) => m.value)).size, WOM_METRICS.length,
  'no metric is listed twice');
for (const m of WOM_METRICS) {
  assert.match(m.value, /^[a-z0-9_]+$/, `${m.value} is spelled the way WOM spells it`);
  assert.ok(METRIC_GROUPS.includes(m.group), `${m.value} is in a group the picker shows`);
  assert.ok(m.name && m.label, `${m.value} has something to show in both places`);
}
assert.ok(isKnownMetric('zulrah') && !isKnownMetric('not_a_boss'));

// The list used to hold six bosses and six skills, so Boss of the Week could
// not name most bosses and Skill of the Week could not name most skills. It
// is generated from the live API now; these are the counts that WOM serves,
// and a regeneration that quietly drops half of them should fail here.
const byGroup = (g) => WOM_METRICS.filter((m) => m.group === g);
assert.equal(byGroup('Skills').length, 25, 'every skill, not a handful');
assert.ok(byGroup('Bosses').length >= 60, 'the bosses, not a handful');
assert.equal(byGroup('Clues').length, 7, 'all tiers plus the total');

// WOM files raids under bosses, so the Raids group is ours to maintain and the
// only part of this list a regeneration cannot get right by itself. Held both
// ways: a raid added to RAIDS but not regenerated fails, and so does one that
// was regenerated into Bosses -- which is how The Fractured Archive spent its
// first five days, lost among sixty-odd bosses.
assert.deepEqual(
  byGroup('Raids').map((m) => m.value), RAIDS,
  'the Raids group is exactly RAIDS, in that order',
);
for (const v of RAIDS) {
  assert.ok(isKnownMetric(v), `${v} is a metric WOM actually serves`);
}
for (const g of METRIC_GROUPS) {
  assert.ok(byGroup(g).length > 0, `${g} is not an empty heading`);
  assert.equal(new Set(byGroup(g).map((m) => m.name)).size, byGroup(g).length,
    `no two options read the same under ${g}`);
}
// The ones an organiser reaches for, by the names this project calls them.
for (const v of ['overall', 'slayer', 'zulrah', 'chambers_of_xeric', 'clue_scrolls_all', 'ehb']) {
  assert.ok(isKnownMetric(v), `${v} is pickable`);
}

// The competition on wiseoldman.net. Their own routes: /competitions/:id is
// the standings, and /participants under it is who is actually being counted,
// which is the page that answers whether a latecomer really got added.
assert.equal(womCompetitionUrl(162883), 'https://wiseoldman.net/competitions/162883');
assert.equal(womCompetitionUrl(162883, 'participants'),
  'https://wiseoldman.net/competitions/162883/participants');
// Null until the create request comes back, and a link to nowhere is worse
// than no link.
assert.equal(regionWomUrl({ id: 7, metric: 'ehb' }), 'https://wiseoldman.net/competitions/7?metric=ehb');
assert.equal(regionWomUrl(null), null);
assert.equal(womCompetitionUrl(null), null);
assert.equal(womCompetitionUrl(undefined), null);
assert.equal(womCompetitionUrl(''), null);
assert.equal(womCompetitionUrl(0), null, 'no competition is ever id zero');

// Which figure the ladder is sorted on, in words.
assert.equal(rankedLabel({ ranked_by: 'wom', wom_metric: 'zulrah' }), 'Boss — Zulrah');
assert.equal(rankedLabel({ ranked_by: 'declared', declared_label: 'Total loot' }), 'Total loot');
assert.equal(rankedLabel(null), '');

// ---- Several metrics at once (20261207120000) ----

assert.deepEqual(setupMetrics({ wom_metric: 'zulrah' }), ['zulrah'], 'an old setup is a list of one');
assert.deepEqual(setupMetrics({ wom_metric: 'theatre_of_blood', wom_metrics: ['theatre_of_blood', 'theatre_of_blood_hard_mode'] }),
  ['theatre_of_blood', 'theatre_of_blood_hard_mode']);
assert.deepEqual(setupMetrics(null), []);
assert.equal(metricsLabel(['theatre_of_blood']), 'Raid — Theatre Of Blood', 'one is named as it always was');
assert.equal(metricsLabel(['theatre_of_blood', 'theatre_of_blood_hard_mode']),
  'Raids — Theatre Of Blood + Theatre Of Blood (HM)');
assert.equal(metricsLabel(RAIDS), 'All raids', 'every raid is "All raids", however many there are');
assert.equal(metricsLabel(RAIDS.slice(0, 4)), 'Raids — 4 together', 'past three, the count');
assert.equal(metricsLabel(['zulrah', 'theatre_of_blood']), 'Zulrah + Theatre Of Blood', 'across groups, just the names');
assert.equal(metricLabel('theatre_of_blood,theatre_of_blood_hard_mode'),
  'Raids — Theatre Of Blood + Theatre Of Blood (HM)', 'the feed\'s comma list reads as the same words');
assert.equal(rankedLabel({ ranked_by: 'wom', wom_metric: 'chambers_of_xeric', wom_metrics: RAIDS }), 'All raids');

// ---- The feed ----
//
// Same hand-off snakes and territory use: null for anything that is not ours,
// so the shared switch in EventFeed has it.

assert.equal(challengeEventText({ type: 'tile_completed', payload: {} }, 'Alpha'), null);
assert.equal(
  challengeEventText({ type: 'game_started', payload: { mode: 'bingo' } }, 'Alpha'), null,
  'a bingo starting is not ours to word',
);
assert.match(
  challengeEventText({ type: 'game_started', payload: { mode: 'challenge', entrants: 1 } }, 'x'),
  /1 entrant so far/,
  'one entrant is not "1 entrants"',
);
assert.match(
  challengeEventText({ type: 'game_started', payload: { mode: 'challenge', entrants: 12 } }, 'x'),
  /12 entrants/,
);

// Who started it, which the clock writes into the payload. An event started
// before there was a clock carries no `scheduled` key at all, and has to read
// the way it always did rather than claiming a start time it never had.
assert.match(
  challengeEventText({
    type: 'game_started', payload: { mode: 'challenge', entrants: 3, scheduled: true },
  }, 'x'),
  /^The start time came/,
  'the clock says so',
);
assert.match(
  challengeEventText({ type: 'game_started', payload: { mode: 'challenge', entrants: 3 } }, 'x'),
  /^The event has begun/,
  'an older event, and an organiser going early, read the same',
);

const declared = challengeEventText({
  type: 'challenge_declared',
  payload: { by_name: 'Kaylee', amount: 2500, label: 'Total loot', unit: 'gp' },
}, 'Alpha');
assert.equal(declared, 'Kaylee put in 250m for total loot.');

// An organiser correcting a figure writes the same event with its own name on
// it. Saying so is the whole point: a number changed behind someone's back is
// worse than a wrong one.
const altered = challengeEventText({
  type: 'challenge_declared',
  payload: {
    by_name: 'Kaylee', amount: 1800, label: 'Total loot', unit: 'gp',
    altered_by: 'uuid', altered_by_name: 'Boris',
  },
}, 'Alpha');
assert.equal(altered, "Boris set Kaylee's total loot to 180m.");

assert.equal(
  challengeEventText({
    type: 'challenge_ended',
    payload: {
      reason: 'time_up', solo: true, winner_name: 'Kaylee', score: 2500,
      ranked_by: 'declared', label: 'Total loot', unit: 'gp',
    },
  }, 'x'),
  'Time is up — Kaylee wins with 250m.',
);
assert.equal(
  challengeEventText({
    type: 'challenge_ended',
    payload: {
      reason: 'admin', solo: false, winner_name: 'Alpha', score: 412,
      ranked_by: 'wom', label: 'zulrah',
    },
  }, 'x'),
  'The organiser called it — Alpha wins with 412 Boss — Zulrah.',
);

assert.equal(
  challengeEventText({
    type: 'challenge_ended',
    payload: { reason: 'time_up', solo: false, winner_name: null, score: null, ranked_by: 'wom', label: 'zulrah' },
  }, 'x'),
  'Time is up — nobody scored.',
);
assert.equal(
  challengeEventText({
    type: 'challenge_ended',
    payload: {
      corrected: true, reason: 'time_up', solo: false, winner_name: 'West', score: 2000,
      ranked_by: 'declared', label: 'Loot value', unit: 'gp',
    },
  }, 'x'),
  'Result corrected — West wins with 200m.',
);
assert.match(
  challengeEventText({
    type: 'challenge_ended',
    payload: { reason: 'time_up', winner_name: 'Ann', score: 7, ranked_by: 'wom', label: 'zulrah', old_figures: true },
  }, 'x'),
  /Wise Old Man did not answer/,
);

// Only the players' own number needs time after the end.
assert.equal(closesAt('2026-12-25T20:00:00Z', 'declared'), '2026-12-25T20:15:00.000Z');
assert.equal(closesAt('2026-12-25T20:00:00Z', 'wom'), '2026-12-25T20:00:00.000Z');
assert.equal(closesAt(null, 'declared'), null);

// ---- The database agrees ----
//
// Both ceilings are enforced server-side. A box that lets a player past one
// only turns a clear refusal into a confusing one.

const rpcs = readFileSync(
  new URL('../../supabase/migrations/20261026120200_challenge_rpcs.sql', import.meta.url),
  'utf8',
);
assert.ok(
  rpcs.includes(`select ${MAX_FIGURE}::bigint`),
  'MAX_FIGURE matches challenge_max_figure()',
);
assert.ok(
  new RegExp(`challenge_max_evidence\\(\\)[\\s\\S]{0,160}select ${MAX_EVIDENCE}\\b`).test(rpcs),
  'MAX_EVIDENCE matches challenge_max_evidence()',
);
// The stored unit, which both sides have to agree on or every gp figure is out
// by a factor of ten.
assert.equal(PER_MILLION, 10, 'gp is stored in tenths of a million');
assert.ok(
  rpcs.includes('tenths of a million') || readFileSync(
    new URL('../../supabase/migrations/20261026120100_challenge_foundation.sql', import.meta.url),
    'utf8',
  ).includes('tenths of a million'),
  'the migration says which unit the declared figure is in',
);

const listSql = readFileSync(
  new URL('../../supabase/migrations/20261026120300_challenge_list.sql', import.meta.url),
  'utf8',
);
for (const key of ['solo', 'wom_metric', 'declared_label', 'declared_unit', 'ranked_by', 'joined', 'entrants',
  // Both times, because both are acted on now: the clock on an open page is
  // what starts and finishes an event, and it reads them from here.
  'starts_at', 'ends_at']) {
  assert.ok(listSql.includes(`'${key}'`), `challenge_list answers with ${key}`);
}

// ---- The clock ----
//
// There is no scheduler, so a scheduled event is only as good as the function
// an open page calls and the grants on it. None of this can be run here, so
// what is checked is the shape of the migration that defines it -- which is
// where the two mistakes that would matter live.

const schedule = readFileSync(
  new URL('../../supabase/migrations/20261026150000_challenge_schedule.sql', import.meta.url),
  'utf8',
);

// The overdue beat has to outpace the idle one, or the ending's second pass --
// the one that settles the ladder on fresh figures -- waits a whole minute.
assert.ok(CLOCK_TICK_MS < WOM_PULSE_MS, 'the clock is read faster than the hiscores are');

// Granting a transition to every signed-in player is the one mistake in here
// that would not show on screen: `challenge_do_end` with no checks in front of
// it ends anybody's event.
for (const fn of ['challenge_do_start(uuid, uuid)', 'challenge_do_end(uuid)']) {
  assert.ok(
    new RegExp(`revoke execute on function ${fn.replace(/[()]/g, '\\$&')}[\\s\\S]{0,80}authenticated`)
      .test(schedule),
    `${fn} is not something a player can call`,
  );
}
assert.ok(/grant execute on function challenge_tick\(uuid\)\s*\n?\s*to authenticated/.test(schedule),
  'challenge_tick is something a player can call -- an open page is the scheduler');
assert.ok(/for update/.test(schedule),
  'the tick locks the row, so a clan of open browsers starts an event once');

// `create or replace` cannot change an argument list, so the old signature is
// dropped by hand. Getting one of the three lists wrong leaves either a stale
// overload PostgREST can pick or a function nobody may execute -- and the
// start time went in the middle of the list, so every one of them moved.
const OLD_ARGS = 'text, timestamptz, boolean, text, text, text, text, text[], boolean';
const NEW_ARGS = 'text, timestamptz, timestamptz, boolean, text, text, text, text, text[], boolean';
assert.ok(schedule.includes(`drop function if exists admin_new_challenge(${OLD_ARGS})`),
  'the nine-argument admin_new_challenge is dropped');
for (const verb of ['revoke', 'grant']) {
  assert.ok(new RegExp(`${verb} execute on function admin_new_challenge\\(${NEW_ARGS
    .replace(/[[\]]/g, '\\$&')}\\)`).test(schedule),
  `the ten-argument admin_new_challenge is ${verb}ed`);
}

// ---- The artwork the metric picker shows ----
//
// METRIC_ICON is written by hand, against slugs owned by the tile boards. A
// boss renamed on disk, or a typo in the map, would show as an empty tile in
// a picker nobody looks at twice -- so it is caught here instead.

const iconSet = new Set(ICONS);
const withArt = WOM_METRICS.filter((m) => metricIcon(m.value));
for (const m of withArt) {
  assert.ok(iconSet.has(metricIcon(m.value)),
    `${m.value} resolves to a slug that is in public/icons`);
}

// A floor, not the exact figure: adding artwork should never fail the suite,
// and losing a third of it should never pass quietly. 112 of 114 today.
assert.ok(withArt.length >= 108,
  `at least 108 metrics have artwork (have ${withArt.length})`);

// Seven clue tiles, seven pictures. They shared the elite scroll for a while
// with Master alone in a casket, and a row of near-identical tiles with one odd
// one reads as a mistake. A repeat here means the map has drifted back.
const clueArt = WOM_METRICS.filter((m) => m.group === 'Clues').map((m) => metricIcon(m.value));
assert.ok(clueArt.every(Boolean), 'every clue tier has artwork');
assert.equal(new Set(clueArt).size, clueArt.length,
  `every clue tier has its own (found ${clueArt.join(', ')})`);

// The two that are not waiting for a sprite either: Wise Old Man works them
// out rather than the game handing them to you, so the worded tile is where
// they end up. Listed so that art landing for them is a deliberate change.
for (const value of ['ehp', 'ehb']) {
  assert.ok(WOM_METRICS.some((m) => m.value === value),
    `${value} is still a metric`);
  assert.equal(metricIcon(value), null, `${value} has nothing to draw`);
}

// So the worded tile says what the metric is called. The bracketed form wins,
// or both efficiency figures come out "EEH" and the only two tiles this
// function still draws are indistinguishable.
assert.equal(metricInitials('Efficient hours played (EHP)'), 'EHP');
assert.equal(metricInitials('Efficient hours bossed (EHB)'), 'EHB');
assert.equal(metricInitials('Last Man Standing'), 'LMS');
assert.equal(metricInitials('Wintertodt'), 'WI', 'one capital falls back to two letters');
for (const m of WOM_METRICS) {
  if (metricIcon(m.value)) continue;
  assert.ok(metricInitials(m.name).length >= 2, `${m.value} gets a readable word`);
}

// Every word, in any order, across the name and the group.
assert.deepEqual(searchMetrics('zulrah').map((m) => m.value), ['zulrah'],
  'search finds a boss by name');
assert.ok(searchMetrics('raid tombs').length === 2,
  'search matches words in any order, and knows the group');
assert.equal(searchMetrics('').length, WOM_METRICS.length,
  'an empty search is the whole list');
assert.equal(searchMetrics('qqq').length, 0, 'a miss is a miss');

// What the delete dialog says happens on Wise Old Man. A competition we hold
// the code for is deleted with the event (20261221130000); the rest stay.
assert.equal(womLeftByDelete(null), null, 'no WOM details: nothing to warn about');
assert.equal(womLeftByDelete({ competition_id: null, pending: false, tried: false }), null,
  'never asked WOM for anything: nothing to warn about');
assert.deepEqual(womLeftByDelete({ competition_id: 85123, has_code: true }),
  { kind: 'code', id: 85123 }, 'a competition with its code');
assert.deepEqual(womLeftByDelete({ competition_id: 85123, has_code: false }),
  { kind: 'no-code', id: 85123 }, 'a competition linked by hand without its code');
assert.equal(womLeftByDelete({ competition_id: null, pending: true, tried: false }).kind, 'waiting',
  'a create request still out');
assert.equal(womLeftByDelete({ competition_id: null, pending: false, tried: true }).kind, 'lost',
  'a create request whose answer was lost');

// The Delete button asks before it deletes a challenge, and shows the warning.
const adminSrc = readFileSync(new URL('../src/components/Admin.jsx', import.meta.url), 'utf8');
assert.match(adminSrc, /adminChallengeWom\(g\.id\), null, \{ refresh: \[\] \}/,
  'the Delete button reads the WOM details before it asks');
assert.match(adminSrc, /<ChallengeDeleteWarning/, 'and shows them in the dialog');
assert.match(adminSrc, /isAdmin && \{ key: 'delete', label: 'Delete', danger: true, onSelect: remove \}/,
  'only an admin is shown it');
assert.equal(adminSrc.match(/onSelect: remove\b/g).length, 1, 'and it is the only way to it');
assert.match(adminSrc, /<WomDeletions /, 'and WOM\'s answer has a card to show up in');

// One delete request sent to WOM, as the card shows it.
const t0 = Date.parse('2026-12-21T12:00:00Z');
const asked = (ago, extra = {}) => ({
  requested_at: new Date(t0 - ago).toISOString(), outcome: null, has_code: true, ...extra,
});
assert.equal(womDeletionState(asked(1000), t0).label, 'Waiting', 'no answer yet: waiting');
assert.equal(womDeletionState(asked(1000), t0).poll, 4000, 'read again soon while an answer is due');
assert.equal(womDeletionState(asked(10 * 60000), t0).poll, 60000,
  'then once a minute, not every few seconds for six hours');
assert.equal(womDeletionState(asked(1000), t0).open, false, 'nothing to do while waiting');
for (const outcome of ['deleted', 'already_gone']) {
  const s = womDeletionState(asked(0, { outcome, has_code: false }), t0);
  assert.equal(s.tone, 'active', `${outcome} is done`);
  assert.equal(s.open || s.retry || s.reveal, false, `${outcome} offers nothing more`);
  assert.equal(s.poll, null, `${outcome} is not read again`);
}
for (const outcome of ['refused', 'no_answer']) {
  const s = womDeletionState(asked(0, { outcome }), t0);
  assert.equal(s.tone, 'refused', `${outcome} is red: the competition may still be there`);
  assert.equal(s.open && s.retry && s.reveal, true, `${outcome} can be tried again, with its code`);
  const gone = womDeletionState(asked(0, { outcome, has_code: false }), t0);
  assert.equal(gone.retry || gone.reveal, false, `${outcome} without a code cannot be sent again`);
  assert.equal(gone.open, true, 'but it can still be set aside');
}
assert.equal(womDeletionsPoll([], t0), null, 'an empty list is not read again');
assert.equal(womDeletionsPoll([asked(0, { outcome: 'refused' })], t0), null,
  'nor is one with nothing outstanding');
assert.equal(womDeletionsPoll([asked(10 * 60000), asked(1000)], t0), 4000,
  'the soonest wait wins');

console.log(`challenge selftest: ok (${WOM_METRICS.length} metrics, ${withArt.length} with art)`);
