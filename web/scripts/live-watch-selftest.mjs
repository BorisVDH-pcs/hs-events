// Keeping an organiser's tracking screen up to date (lib/liveWatch.js): when it
// re-reads, when it says it is offline, and that it stops cleanly.
//
// Everything the browser would supply -- the Realtime channel, the clock,
// timers, window and document -- is a fake here, so every case is exact.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OFFLINE_POLL_MS, RECHECK_THROTTLE_MS, watchGame } from '../src/lib/liveWatch.js';

// ---- the fakes ----

function makeWorld() {
  const w = {
    clock: 0,
    reads: 0,
    lives: [],
    channel: null,       // { gameId, onEvent, onStatus, closed }
    intervals: new Map(),
    nextTimer: 1,
    listeners: { win: new Map(), doc: new Map() },
    doc: { hidden: false },
  };
  const target = (map) => ({
    addEventListener: (type, fn) => map.set(type, fn),
    removeEventListener: (type, fn) => { if (map.get(type) === fn) map.delete(type); },
  });
  w.win = target(w.listeners.win);
  Object.assign(w.doc, target(w.listeners.doc));
  w.timers = {
    setInterval: (fn, ms) => { const id = w.nextTimer++; w.intervals.set(id, { fn, ms, due: w.clock + ms }); return id; },
    clearInterval: (id) => { w.intervals.delete(id); },
  };
  // Moves the clock on, firing every interval that comes due on the way.
  w.advance = (ms) => {
    const end = w.clock + ms;
    for (;;) {
      const next = [...w.intervals.values()].filter((t) => t.due <= end).sort((a, b) => a.due - b.due)[0];
      if (!next) break;
      w.clock = next.due;
      next.due += next.ms;
      next.fn();
    }
    w.clock = end;
  };
  w.subscribe = (gameId, onEvent, onStatus) => {
    w.channel = { gameId, onEvent, onStatus, closed: false };
    return () => { w.channel.closed = true; };
  };
  w.start = (extra = {}) => watchGame({
    gameId: 'g1',
    subscribe: w.subscribe,
    refresh: () => { w.reads += 1; },
    onLive: (s) => w.lives.push(s),
    win: w.win,
    doc: w.doc,
    timers: w.timers,
    now: () => w.clock,
    ...extra,
  });
  return w;
}

// ---- connecting, then live ----
{
  const w = makeWorld();
  w.start();
  assert.equal(w.channel.gameId, 'g1', 'subscribes to the game it was given');
  assert.deepEqual(w.lives, ['connecting'], 'starts out connecting');
  assert.equal(w.reads, 0, 'no read of its own: the screen loads itself on mount');

  w.channel.onStatus('SUBSCRIBED');
  assert.deepEqual(w.lives, ['connecting', 'live']);
  assert.equal(w.reads, 1, 'connecting reads once, to catch up');
  assert.equal(w.intervals.size, 0, 'no poll while live');

  w.channel.onEvent({ type: 'tile_completed' });
  w.channel.onEvent({ type: 'snakes_rolled' });
  assert.equal(w.reads, 3, 'every game event re-reads');

  w.advance(OFFLINE_POLL_MS * 4);
  assert.equal(w.reads, 3, 'nothing polls while the channel is live');
}

// ---- the channel drops, the screen keeps moving, then it comes back ----
{
  const w = makeWorld();
  w.start();
  w.channel.onStatus('SUBSCRIBED');
  w.reads = 0;

  w.channel.onStatus('CHANNEL_ERROR');
  assert.equal(w.lives.at(-1), 'offline', 'a channel error says offline');
  assert.equal(w.intervals.size, 1, 'and starts the poll');
  assert.equal(w.reads, 0, 'without a read of its own: nothing is known to have changed yet');

  w.advance(OFFLINE_POLL_MS - 1);
  assert.equal(w.reads, 0);
  w.advance(1);
  assert.equal(w.reads, 1, `re-reads every ${OFFLINE_POLL_MS / 1000} seconds while offline`);
  w.advance(OFFLINE_POLL_MS * 3);
  assert.equal(w.reads, 4);

  w.channel.onStatus('CHANNEL_ERROR');
  assert.equal(w.intervals.size, 1, 'a second error does not start a second poll');
  assert.equal(w.lives.filter((s) => s === 'offline').length, 1, 'nor say offline twice');

  w.channel.onStatus('SUBSCRIBED');
  assert.equal(w.lives.at(-1), 'live', 'back to live on reconnect');
  assert.equal(w.reads, 5, 'and re-reads at once: whatever happened during the gap was missed');
  assert.equal(w.intervals.size, 0, 'the poll stops');
}

// ---- a timeout counts as offline; CLOSED does not ----
{
  const w = makeWorld();
  w.start();
  w.channel.onStatus('TIMED_OUT');
  assert.equal(w.lives.at(-1), 'offline', 'a join that timed out is offline');

  const v = makeWorld();
  v.start();
  v.channel.onStatus('SUBSCRIBED');
  v.channel.onStatus('CLOSED');
  assert.equal(v.lives.at(-1), 'live', 'CLOSED (StrictMode, teardown) is not a fault');
  assert.equal(v.intervals.size, 0);
}

// ---- still connecting is polled too, and a hidden tab is not ----
{
  const w = makeWorld();
  w.start();
  w.advance(OFFLINE_POLL_MS);
  assert.equal(w.reads, 1, 'a channel that never connects still moves the screen');

  w.doc.hidden = true;
  w.advance(OFFLINE_POLL_MS * 3);
  assert.equal(w.reads, 1, 'no polling while the tab is hidden');
  w.doc.hidden = false;
  w.listeners.doc.get('visibilitychange')();
  assert.equal(w.reads, 2, 'coming back re-reads instead');
}

// ---- coming back to the tab ----
{
  const w = makeWorld();
  w.start();
  w.channel.onStatus('SUBSCRIBED');
  w.reads = 0;
  w.clock = 10_000;

  // Both fire on the same return: one read, not two.
  w.listeners.win.get('focus')();
  w.listeners.doc.get('visibilitychange')();
  assert.equal(w.reads, 1, 'focus and visibilitychange together read once');

  w.clock += RECHECK_THROTTLE_MS - 1;
  w.listeners.win.get('focus')();
  assert.equal(w.reads, 1, `throttled to one read per ${RECHECK_THROTTLE_MS} ms`);
  w.clock += 1;
  w.listeners.win.get('focus')();
  assert.equal(w.reads, 2);

  w.doc.hidden = true;
  w.clock += RECHECK_THROTTLE_MS * 2;
  w.listeners.doc.get('visibilitychange')();
  assert.equal(w.reads, 2, 'going AWAY from the tab reads nothing');
}

// ---- a caller that handles focus itself ----
{
  const w = makeWorld();
  w.start({ recheckOnFocus: false });
  assert.equal(w.listeners.win.size + w.listeners.doc.size, 0, 'adds no focus listeners');
  w.channel.onStatus('SUBSCRIBED');
  assert.equal(w.reads, 1, 'but still catches up on connect');
}

// ---- stopping ----
{
  const w = makeWorld();
  const stop = w.start();
  w.channel.onStatus('CHANNEL_ERROR');
  const channel = w.channel;
  stop();
  assert.equal(channel.closed, true, 'unsubscribes from the channel');
  assert.equal(w.intervals.size, 0, 'stops the poll');
  assert.equal(w.listeners.win.size + w.listeners.doc.size, 0, 'removes its focus listeners');

  const before = w.reads;
  const lives = w.lives.length;
  channel.onEvent({ type: 'late' });
  channel.onStatus('SUBSCRIBED');
  assert.equal(w.reads, before, 'an event arriving after the stop reads nothing');
  assert.equal(w.lives.length, lives, 'and a late status changes nothing');
}

// ---- nothing to watch ----
{
  const w = makeWorld();
  const stop = w.start({ gameId: null });
  assert.equal(w.channel, null, 'no game, no channel');
  assert.deepEqual(w.lives, []);
  stop();
}

// ---- the screens use it ----
//
// The bug this exists for was a screen that opened a channel and nothing
// else. Each of these read the standings off a bare .subscribe() until now.

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
for (const file of [
  'components/territory/TerritoryAdminTrack.jsx',
  'components/snakes/SnakesAdminTrack.jsx',
]) {
  const s = src(file);
  assert.match(s, /useLiveGame\(/, `${file} keeps itself live through useLiveGame`);
  assert.match(s, /<LiveWarning /, `${file} says so when it cannot`);
  assert.doesNotMatch(s, /\.subscribe\(\)/, `${file} opens no bare channel of its own`);
}
{
  const s = src('components/Admin.jsx');
  const regions = s.slice(s.indexOf('function RegionsAdminTrack('));
  assert.match(regions.slice(0, 2000), /useLiveGame\(/, 'RegionsAdminTrack keeps itself live through useLiveGame');
  assert.match(regions.slice(0, 2000), /<LiveWarning /, 'RegionsAdminTrack says so when it cannot');
  assert.doesNotMatch(s, /\.subscribe\(\)/, 'the console opens no bare channel');
}

console.log('live-watch selftest: ok');
