/**
 * Admin console harness. Open /preview-admin.html on `npm run preview:evidence`.
 *
 * The REAL Admin component against an in-memory database (stub-admin.js), so
 * creating a bingo, building its card and filling its roster can be clicked
 * through without touching the live project. State lasts until a reload.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Admin from '../components/Admin.jsx';
import { challengeFixtures, previewGames, rpcFixtures } from './stub-supabase.js';
import { previewChallenge, previewWom } from './stub-admin.js';
import { seedBuyins } from './buyin-fixtures.js';
import '../styles.css';
import '../admin.css';
import '../seasons.css';
import '../lib/season.js';

// The evidence log is the evidence harness's fixture; an empty one here.
rpcFixtures.admin_list_evidence = [];

// ---- the challenge seeded in stub-admin.js ------------------------------
//
// Track's challenge tabs -- the ladder, the entrants and the Wise Old Man
// link -- were the one path in this console with nothing to render against,
// so the only way to look at them was a real event on a real project. That is
// how the evidence screen drifted, and it is why this is here.
//
// Scored on the hiscores with a declared figure beside it: the shape that
// puts every part of the screen on at once.
const [tide, wise] = previewChallenge.teams;

// `?raids=two` counts Theatre of Blood and its Hard Mode together, which is
// what Track -> Wise Old Man -> "What is counted" exists to change.
const RAIDS_TWO = new URLSearchParams(window.location.search).get('raids') === 'two';

previewGames.rows = [{
  game_id: previewChallenge.gameId,
  solo: false,
  ranked_by: 'wom',
  wom_metric: RAIDS_TWO ? 'theatre_of_blood' : 'zulrah',
  wom_metrics: RAIDS_TWO ? ['theatre_of_blood', 'theatre_of_blood_hard_mode'] : ['zulrah'],
  declared_label: 'Loot value',
  declared_unit: 'gp',
  all_accounts: false,
  entrants: 4,
}, {
  game_id: previewChallenge.soloGameId,
  solo: true,
  ranked_by: 'wom',
  wom_metric: 'nex',
  declared_label: null,
  declared_unit: null,
  all_accounts: false,
  entrants: 0,
}];

// Mid-event, and deliberately uneven: one entrant checked, one whose number an
// organiser corrected, one still on no team at all, one who sent a second
// picture after the first. A tidy fixture would hide exactly the states this
// screen exists to handle.
//
// The shots point at files this harness actually serves, not at example.invalid
// as they did while they were links: the review list draws the picture now, and
// a fixture of broken images would say nothing about the screen.
challengeFixtures.entries = [
  {
    entry_id: 'e1', name: 'Zezima', rsn: 'Zezima', team_id: tide.id,
    declared: 2500, wom_gained: 184, verified_at: null,
    altered_by: null, altered_by_name: null,
    evidence: [
      { id: 's0', phase: 'start', url: '/icons/coins.png', note: 'Cropped wrong' },
      { id: 's1', phase: 'start', url: '/territory/osrs-world.webp', note: 'Bank before' },
      { id: 's2', phase: 'finish', url: '/logo.webp', note: null },
    ],
  },
  {
    entry_id: 'e2', name: 'Hexis', rsn: 'Hexis', team_id: wise.id,
    declared: 4100, wom_gained: 301, verified_at: new Date().toISOString(),
    altered_by: null, altered_by_name: null,
    evidence: [{ id: 's3', phase: 'finish', url: '/icons/zulrah.png', note: null }],
  },
  {
    entry_id: 'e3', name: 'Fawkes', rsn: 'Fawkes Alt', team_id: tide.id,
    declared: 900, wom_gained: 77, verified_at: null,
    altered_by: 'u1', altered_by_name: 'Boris',
    evidence: [],
  },
  {
    entry_id: 'e4', name: 'Nexling', rsn: 'Nexling', team_id: null,
    declared: null, wom_gained: 12, verified_at: null,
    altered_by: null, altered_by_name: null,
    evidence: [],
  },
  // A second one ready to check, so "Mark checked & next" has somewhere to
  // go, and one with only half the pair in.
  {
    entry_id: 'e5', name: 'RisqueRaichu', rsn: 'RisqueRaichu', team_id: wise.id,
    declared: 1840, wom_gained: 77, verified_at: null,
    altered_by: null, altered_by_name: null,
    evidence: [
      { id: 's4', phase: 'start', url: '/logo.webp', note: 'Loot tracker reset' },
      { id: 's5', phase: 'finish', url: '/territory/osrs-world.webp', note: null },
    ],
  },
  {
    entry_id: 'e6', name: 'Jashin', rsn: 'Jashin', team_id: tide.id,
    declared: 620, wom_gained: 80, verified_at: null,
    altered_by: null, altered_by_name: null,
    evidence: [{ id: 's6', phase: 'start', url: '/icons/coins.png', note: null }],
  },
];

challengeFixtures.standings = [
  { place: 1, name: wise.name, team_id: wise.id, declared: 4100, wom_gained: 301, entrants: 1 },
  { place: 2, name: tide.name, team_id: tide.id, declared: 3400, wom_gained: 261, entrants: 2 },
];

// `?buyin=on` gives the challenge a 25m buy-in with a spread of payments, for
// Configure -> Game's buy-in card and Track -> Buy-ins.
if (new URLSearchParams(window.location.search).get('buyin') === 'on') {
  seedBuyins(previewChallenge.gameId);
}

challengeFixtures.wom = {
  competition_id: 85123,
  fetched_at: new Date(Date.now() - 4 * 60000).toISOString(),
  has_code: true,
};

// Deleting that event asks WOM to delete competition 85123 too. `?wom=refused`
// has WOM refuse it, so the Try again / Show code / Set aside row can be
// reached from a delete; the seeded row below is one already refused.
previewWom.competitionOf[previewChallenge.gameId] = 85123;
previewWom.answer = new URLSearchParams(window.location.search).get('wom') === 'refused'
  ? 'refused' : 'deleted';
previewWom.deletions.push({
  request_id: 990, competition_id: 84410, game_name: 'Boss of the Week — Vorkath',
  requested_at: new Date(Date.now() - 3 * 3600000).toISOString(), requested_by: 'Hexis',
  attempts: 1, answered_at: new Date(Date.now() - 3 * 3600000 + 2000).toISOString(),
  status_code: 403, outcome: 'refused', detail: 'Incorrect verification code', has_code: true,
});

// `?mod=challenge,bingo` is the console a moderator of those modes gets.
const MOD_MODES = new URLSearchParams(window.location.search).get('mod')?.split(',') ?? null;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <main className="app">
      <Admin isAdmin={!MOD_MODES} modes={MOD_MODES ?? undefined} />
    </main>
  </StrictMode>
);
