import assert from 'node:assert/strict';
import {
  MAX_BUYIN, amountToTenths, buyinState, buyinTotals, defaultFilter, difference,
  differenceWords, filterCounts, gp, inFilter, payInstruction, payWays, tenthsToInput, viaWords,
} from '../src/lib/buyin.js';
import { announceEntry, onEntry } from '../src/lib/entries.js';

// ---- Amounts: tenths of a million, as everywhere else ----

assert.equal(gp(250), '25m');
assert.equal(gp(5), '0.5m');
assert.equal(gp(12500), '1,250m', 'thousands are grouped');
assert.equal(gp(0), '0m');
assert.equal(gp(null), '—');

assert.equal(amountToTenths('25'), 250);
assert.equal(amountToTenths('0,5'), 5, 'a decimal comma is a decimal point');
assert.equal(amountToTenths('2500'), 25000, 'past a value tile’s 1000m ceiling');
assert.equal(amountToTenths('0.55'), null, 'two decimals are refused, not rounded');
assert.equal(amountToTenths(''), null);
assert.equal(amountToTenths('-5'), null);
assert.ok(MAX_BUYIN === 100000, 'the database’s ceiling');
assert.equal(tenthsToInput(250), '25');
assert.equal(tenthsToInput(null), '');

// ---- How to pay: the sentence on the player's sheet ----

const both = { amount: 250, pay_to: 'HS Bank', coffer: true };
assert.equal(payInstruction(both), 'Trade 25m to HS Bank, or put it in the clan coffer.');
assert.equal(payInstruction({ ...both, coffer: false }), 'Trade 25m to HS Bank.');
assert.equal(payInstruction({ ...both, pay_to: null }), 'Put 25m in the clan coffer.');
assert.equal(payInstruction({ ...both, pay_to: '   ' }), 'Put 25m in the clan coffer.', 'a blank name is no name');
assert.equal(payInstruction(null), '');
assert.deepEqual(payWays(both), ['trade', 'coffer']);
assert.deepEqual(payWays({ ...both, coffer: false }), ['trade']);
assert.deepEqual(payWays({ ...both, pay_to: '' }), ['coffer']);
assert.equal(viaWords('trade', 'HS Bank'), 'Traded to HS Bank');
assert.equal(viaWords('coffer'), 'Into the clan coffer');
assert.equal(viaWords(null), null);

// ---- Where a player stands ----

assert.equal(buyinState(null).key, 'unpaid');
assert.equal(buyinState({ status: 'sent' }).label, 'Waiting for a check');
assert.equal(buyinState({ status: 'refused' }).label, 'Not received');
assert.equal(buyinState({ status: 'paid' }).admin, 'Paid');

assert.equal(difference(300, 250), 50);
assert.equal(difference(200, 250), -50);
assert.equal(difference(null, 250), null, 'nothing confirmed is no difference');
assert.equal(differenceWords(50), '+5m donated');
assert.equal(differenceWords(-50), '5m short');
assert.equal(differenceWords(0), '');

// ---- The organiser's totals ----

const players = [
  { in_event: true, payment: { status: 'paid', received: 300 } },     // 5m donated
  { in_event: true, payment: { status: 'paid', received: 200 } },     // 5m short
  { in_event: true, payment: { status: 'sent', claimed: 250 } },
  { in_event: true, payment: { status: 'refused' } },
  { in_event: true, payment: null },
  { in_event: false, payment: { status: 'paid', received: 250 } },    // left, still in the pot
];
const t = buyinTotals(players, 250);
assert.deepEqual(
  { players: t.players, paid: t.paid, paidLeft: t.paidLeft, sent: t.sent, refused: t.refused, unpaid: t.unpaid },
  { players: 5, paid: 2, paidLeft: 1, sent: 1, refused: 1, unpaid: 1 },
  'a player who left is not "in" -- not in "2 of 5 paid" -- but their payment counts',
);
assert.equal(t.pot, 750, 'everything that arrived');
assert.equal(t.buyins, 700, 'capped at the buy-in each');
assert.equal(t.donated, 50);
assert.equal(t.short, 50);

assert.deepEqual(filterCounts(players), { sent: 1, unpaid: 2, paid: 3, all: 6 }, 'sent back counts as not paid');
assert.ok(inFilter(players[3], 'unpaid'));
assert.ok(!inFilter(players[3], 'sent'));
assert.equal(defaultFilter(t), 'sent', 'the work first');
assert.equal(defaultFilter(buyinTotals(players.filter((p) => p.payment?.status !== 'sent'), 250)), 'unpaid');
assert.equal(defaultFilter(buyinTotals([players[0]], 250)), 'all', 'nothing left to do');

// ---- A sign-up reaches the buy-in line (lib/entries.js) ----
// So a player can pay the moment they are in, before the event starts, rather
// than once they happen to leave the tab and come back.

assert.doesNotThrow(() => announceEntry('g1'), 'no window (a node script, a server render): says nothing, breaks nothing');
assert.equal(typeof onEntry('g1', () => {}), 'function', 'and still hands back something to unsubscribe with');

globalThis.window = new EventTarget();
let heard = 0;
const off = onEntry('g1', () => { heard += 1; });
announceEntry('g1');
assert.equal(heard, 1, 'a sign-up for this event is heard');
announceEntry('g2');
assert.equal(heard, 1, 'a sign-up for another event is not');
announceEntry(null);
assert.equal(heard, 1, 'nor one with no event');
off();
announceEntry('g1');
assert.equal(heard, 1, 'nothing once unsubscribed');
delete globalThis.window;

console.log('buy-in self-test: all passed');
