/**
 * Region Bingo harness. Open /preview-regions.html on `npm run preview:evidence`.
 *
 * The organiser's practice game (components/regions/RegionsPractice.jsx) with a
 * choice of teams on its bar, and nothing around it. The simulation behind it is
 * lib/regionsPractice.js. "Show before start" is what the screen is before the
 * organiser starts the game, which a practice game never is.
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import RegionsGame from '../components/regions/RegionsGame.jsx';
import RegionsPractice from '../components/regions/RegionsPractice.jsx';
import Wordmark from '../components/Wordmark.jsx';
import { REGIONS, fromServer, regionAt, squaresOf } from '../lib/regions.js';
import { boardFrom, createPractice } from '../lib/regionsPractice.js';
import { xpFixture } from './stub-supabase.js';
import '../styles.css';
import '../admin.css';
import '../player.css';
import '../seasons.css';
import '../lib/season.js';

function BeforeStart() {
  const [{ game, teams, me }] = useState(() => createPractice({ stage: 'start' }));
  const view = fromServer({
    tiles: [],
    regions: {
      threshold: game.region_threshold, is_captain: true, needs_start: true, picks: 0,
      regions: REGIONS.map((r) => ({ key: r.key, opened: false })), worth: {},
    },
  });
  return (
    <RegionsGame
      game={{ ...game, status: 'placement', starts_at: new Date(Date.now() + 3 * 3600000).toISOString() }}
      teams={teams} myTeamId={me} myRole="captain" view={view}
      standings={[]} events={[]} evidence={[]} actions={{}} onRefresh={() => {}}
    />
  );
}

// Tasks that count themselves, at made-up counts. "Update team" answers after a few seconds.
function XpTiles() {
  const [{ game, teams, me }] = useState(() => createPractice({ stage: 'start' }));
  const at = new Date(Date.now() - 5 * 3600000).toISOString();
  const tile = (position, name, icon) => ({
    id: `xp-${position}`, position, name, icon, completion: 'points', required_evidence: 2, evidence_count: 0, options: [],
  });
  const view = fromServer({
    tiles: [tile(1, '4M Cooking XP', 'cooking_skill'), tile(2, 'Earn 80 EHB', 'slayer_helmet'), tile(3, 'Any dragon axe', 'dragon_axe')],
    regions: {
      threshold: 50, is_captain: true, needs_start: false, picks: 0, worth: { 1: 2, 2: 3, 3: 1 },
      wom: { id: 171850, metric: 'ehb' },
      regions: REGIONS.map((r, i) => (i ? { key: r.key, opened: false }
        : { key: r.key, opened: true, opened_at: at, points: 0, need: 3, total: 6, tiles: 3 })),
    },
  });
  return (
    <RegionsGame
      game={{ ...game, status: 'active' }} teams={teams} myTeamId={me} myRole="captain" view={view}
      standings={teams.map((t, i) => ({ team_id: t.id, team_name: t.name, slot: t.slot ?? i + 1, place: i + 1, points: 17 - 5 * i, regions_open: [], picks: 0 }))}
      events={[]} evidence={[]} actions={{ openTile: async () => 'c', settle: async () => {} }} onRefresh={() => {}}
    />
  );
}
{
  const team = { accounts: 12, asking: 0, read_at: new Date(Date.now() - 74 * 60000).toISOString() };
  xpFixture.updateTeam = () => {
    team.asking = 9;
    setTimeout(() => { team.asking = 0; team.read_at = new Date().toISOString(); }, 4000);
    return 9;
  };
  xpFixture.read = () => ({
    tiles: [
      { tile_id: 'xp-1', metric: 'cooking', target: 4000000, gained: 2645120, waiting: 2,
        players: [{ name: 'Zezima', gained: 1210400 }, { name: 'Iron Ursa', gained: 980000 }, { name: 'Nieve', gained: 454720 }] },
      { tile_id: 'xp-2', metric: 'ehb', target: 80, gained: 31.47, waiting: 0, players: [{ name: 'B0aty', gained: 31.47 }] },
    ],
    me: [{ rsn: 'Zezima', problem: null }],
    team: { ...team },
  });
}

// A practice game on an event's board where three tasks count themselves.
const loadCounting = async () => {
  const rows = REGIONS.flatMap((r) => squaresOf(r.key).slice(0, r.key === 'karamja' ? 7 : 5)).map((position, i) => ({
    id: `demo-${position}`, position, name: `Task ${i + 1}`, icon: 'antique_lamp', description: null,
    completion: 'points', required_evidence: 1 + (i % 3), per_set: 1, options: [],
  }));
  const karamja = rows.filter((r) => regionAt(r.position) === 'karamja');
  const counters = [['1M Fishing XP', 'fishing_skill', 'fishing', 1e6], ['3M Fishing XP', 'fishing_skill', 'fishing', 3e6], ['Earn 80 EHB', 'slayer_helmet', 'ehb', 80]]
    .map(([name, icon, metric, target], i) => {
      Object.assign(karamja[i], { name, icon, required_evidence: 2 });
      return { tile_id: karamja[i].id, metric, target };
    });
  [200, 500, 1200].forEach((m, i) => Object.assign(karamja[3 + i],
    { name: `${m}M in loot`, icon: 'coins', completion: 'value', required_evidence: m * 10, per_set: null }));
  return boardFrom({ name: 'Demo event', region_threshold: 60, region_passive: 'karamja' }, rows,
    rows.map(({ position }) => ({ position, worth: 1 })), counters, [{ region: 'karamja', dink_min: 100 }]);
};

function Harness() {
  const [counting, setCounting] = useState(false);
  const [xp, setXp] = useState(false);
  const [prep, setPrep] = useState(false);
  return (
    <main className="app game-app">
      <header className="top"><Wordmark mode="regions" /></header>
      <div className="tabs">
        <button onClick={() => setPrep((p) => !p)}>{prep ? 'Show running game' : 'Show before start'}</button>
        <button onClick={() => setXp((x) => !x)}>{xp ? 'Back' : 'XP tiles'}</button>
        <button onClick={() => setCounting((c) => !c)}>{counting ? 'Made-up tasks' : 'Practise XP tiles'}</button>
      </div>
      {counting ? <RegionsPractice load={loadCounting} teams /> : xp ? <XpTiles /> : prep ? <BeforeStart /> : <RegionsPractice teams />}
    </main>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
