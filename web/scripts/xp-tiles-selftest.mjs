// The wording of Region Bingo's XP and EHB tiles (src/lib/xpTiles.js), and
// that its list of what can be counted is the database's.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gainedText, gainsTable, readAgo } from '../src/lib/teamGains.js';
import { WOM_COUNTERS, amountText, counterText, guessCounter, myAccountNote, teamReadNote, readAmount, withCounters, fromTenths, lootTarget } from '../src/lib/xpTiles.js';

const sql = readFileSync(new URL('../../supabase/migrations/20261229220000_region_xp_tiles.sql', import.meta.url), 'utf8');
const listed = [.../select array\[([^\]]+)\]/.exec(sql)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
assert.deepEqual(WOM_COUNTERS.map((m) => m.value).sort(), listed.sort());

// Never rounded up to a target that is not reached.
assert.equal(amountText('cooking', 1999999), '1.99M');
assert.equal(amountText('cooking', 2000000), '2M');
assert.equal(amountText('cooking', 1320000), '1.32M');
assert.equal(amountText('cooking', 950999), '950K');
assert.equal(amountText('cooking', 0), '0');
assert.equal(amountText('ehb', 149.99), '149.9');
assert.equal(counterText({ metric: 'ehb', gained: 82.4, target: 90 }), '82.4 of 90');

assert.equal(amountText('gp', 0), '0');
assert.equal(amountText('gp', 336), '336');
assert.equal(amountText('gp', 500e3), '500K');
assert.equal(amountText('gp', 12.3e6), '12.3M');
assert.equal(amountText('gp', 999.99e6), '999.9M');
assert.equal(amountText('gp', 1.5e9), '1.5B');
assert.equal(fromTenths(1000), 100e6);

assert.equal(readAmount('cooking', '2M'), 2e6);
assert.equal(readAmount('cooking', '2.5 m'), 2.5e6);
assert.equal(readAmount('cooking', '750k'), 750000);
assert.equal(readAmount('cooking', '2,000,000'), 2e6);
assert.equal(readAmount('ehb', '90'), 90);
for (const bad of ['', '0', 'lots', '-2m']) assert.equal(readAmount('cooking', bad), null, bad);
assert.equal(readAmount('ehb', '2m'), null);

const guess = (name) => { const g = guessCounter(name); return g && `${g.metric} ${g.target}`; };
assert.equal(guess('4M Cooking XP'), 'cooking 4000000');
assert.equal(guess('750k Runecraft experience'), 'runecrafting 750000');
assert.equal(guess('2.5M Mining XP'), 'mining 2500000');
assert.equal(guess('Earn 80 EHB'), 'ehb 80');
for (const other of ['The Challenge Mode Experience', '3 Dragon axes', '4M coins', 'Any skilling pet', null]) {
  assert.equal(guess(other), null, String(other));
}

const now = Date.parse('2026-12-29T12:00:00Z');
const read = (min) => new Date(now - min * 60000).toISOString();
assert.match(myAccountNote([]), /RuneScape name/);
assert.match(myAccountNote([{ rsn: 'B', problem: null }, { rsn: 'A', problem: 'Not on the hiscores.' }]), /^A: Not on/);
assert.equal(myAccountNote([{ rsn: 'A', problem: null }]), null);
assert.match(teamReadNote({ accounts: 30, asking: 12, read_at: read(5) }, now), /12 of 30 to go/);
assert.match(teamReadNote({ accounts: 30, asking: 0, read_at: read(130) }, now), /2 h ago/);
assert.equal(teamReadNote({ accounts: 0, asking: 0, read_at: null }, now), null);
assert.equal(teamReadNote(undefined, now), null);

const tile = { id: 't' };
const view = { tiles: [tile, { id: 'u' }], regions: new Map([['x', { tiles: [tile] }]]) };
assert.equal(withCounters(view, null), view);
const counted = withCounters(view, { tiles: [{ tile_id: 't', gained: 1 }] });
assert.equal(counted.tiles[0].counter.gained, 1);
assert.equal(counted.tiles[1].counter, undefined);
assert.equal(counted.regions.get('x').tiles[0].counter.gained, 1);

// GP tiles on one total: as far as the total, and a drop goes to the open one that closes last.
const gpTile = (id, target, done) => ({ id, evidence_points: 0, claim_status: done ? 'completed' : null, counter: { metric: 'gp', target } });
assert.equal(lootTarget([gpTile('a', 1e6, true), gpTile('b', 5e6), gpTile('c', 9e6), { id: 'x', counter: { metric: 'ehb', target: 1e9 } }, { id: 'y' }]).id, 'c');
assert.equal(lootTarget([gpTile('a', 1e6, true)]), null);
assert.equal(withCounters(view, { tiles: [{ tile_id: 't', metric: 'gp', gained: 21e6 }] }).tiles[0].evidence_points, 210);

// XP and EHB per team in the standings.
const three = [{ id: 'a', name: 'A', slot: 1 }, { id: 'b', name: 'B', slot: 2 }, { id: 'c', name: 'C', slot: 3 }];
const table = gainsTable({ teams: [{ team_id: 'a', ehb: 0 }, { team_id: 'b', ehb: 8 }, { team_id: 'c', ehb: '4' }] }, 'ehb', three);
assert.deepEqual(table.map((r) => [r.id, r.place, r.share]), [['b', 1, 1], ['c', 2, 0.5], ['a', null, 0]]);
assert.deepEqual(gainsTable({ teams: [{ team_id: 'a', ehb: 3 }, { team_id: 'c', ehb: 3 }] }, 'ehb', three).map((r) => r.place), [1, 1, null]);
assert.equal(gainedText('overall', 48_299_999), '48.2M');
assert.equal(gainedText('overall', 1_239_999), '1.23M');
assert.equal(gainedText('ehb', 246.39), '246.3');
assert.equal(readAgo(null), null);
assert.equal(readAgo('2026-01-01T00:00:00Z', Date.parse('2026-01-01T03:10:00Z')), '3 h ago');

console.log('xp tiles: all checks passed');
