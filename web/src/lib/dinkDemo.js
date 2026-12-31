// The Dink demo: four easy tasks a player does with their own Dink
// (supabase/migrations/20261231120000_dink_demo.sql, components/DinkDemo.jsx).
// No imports, so scripts/dink-demo-selftest.mjs loads it as it is.

const gp = (n) => n.toLocaleString('en-GB');

/** The four tasks and how far each is. The amounts are dink_demo_tasks_done's. */
export function demoTasks({ drops = 0, cowhides = 0, chickens = 0, gp: worth = 0 }) {
  return [
    { key: 'any', icon: 'bones', name: 'Any drop', how: 'Kill anything', done: drops >= 1 },
    { key: 'cowhide', icon: 'cowhide', name: 'Cowhide', how: 'Kill a cow', done: cowhides >= 1 },
    {
      key: 'chicken', icon: 'raw_chicken', name: '3 raw chicken', how: 'Kill three chickens',
      done: chickens >= 3, progress: `${Math.min(chickens, 3)} / 3`,
    },
    {
      key: 'gp', icon: 'coins', name: '1,000 GP of loot', how: 'All your drops together',
      done: worth >= 1000, progress: `${gp(Math.min(worth, 1000))} GP`,
    },
  ];
}

const PROBLEMS = {
  unknown_name: {
    short: 'Unknown name',
    title: (rsn) => (rsn ? `We don't know “${rsn}”` : 'We don’t know this RuneScape name'),
    fix: 'The drop arrived, but this RuneScape name is not on your account.',
  },
  no_screenshot: {
    short: 'No screenshot',
    title: () => 'Your drop came without a screenshot',
    fix: 'In Dink, under Loot, turn on Send Image and set Screenshot Min Value to 0.',
  },
  seasonal_world: {
    short: 'Leagues world',
    title: () => 'That was a Leagues world',
    fix: 'Drops only count on normal worlds. Hop and try again.',
  },
  screenshot_type: {
    short: 'Screenshot unreadable',
    title: () => 'We can’t read your screenshot',
    fix: 'Tell an organiser: this should not happen with Dink.',
  },
  screenshot_too_large: {
    short: 'Screenshot too big',
    title: () => 'Your screenshot is too big',
    fix: 'In Dink, under Advanced, set Screenshot Scale to 50%.',
  },
  not_loot: {
    short: 'Not loot',
    title: () => 'Your link works, but loot is missing',
    fix: 'Dink sent something else, such as a level. Turn on Enable loot, then kill something.',
  },
};

/** What is wrong with something that arrived: { short, title, fix }, or null when it counted. */
export function demoProblem(reason, rsn = null) {
  if (!reason) return null;
  const p = PROBLEMS[reason] ?? { short: 'Did not count', title: () => 'Your drop did not count', fix: 'Ask an organiser to have a look.' };
  return { short: p.short, title: p.title(rsn), fix: p.fix };
}

/** One player on the organisers' list, in words. */
export function readyWords({ state, problem, done }) {
  switch (state) {
    case 'ready': return { text: '✓ Ready', tone: 'ok' };
    case 'problem': return { text: demoProblem(problem).short, tone: 'warn' };
    case 'going': return { text: `${done} of 4 done`, tone: '' };
    case 'waiting': return { text: 'Nothing arrived yet', tone: '' };
    case 'link': return { text: 'Has a link, demo not opened', tone: '' };
    default: return { text: 'Not started', tone: '' };
  }
}

const ORDER = ['problem', 'waiting', 'going', 'link', 'none', 'ready'];
/** Who needs help first, the ones who are ready last. */
export const readyOrder = (rows) =>
  [...rows].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
