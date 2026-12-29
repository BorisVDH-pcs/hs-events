import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminSetTileCounter, adminXpTiles } from '../../lib/supabase.js';
import { REGIONS, regionAt, tileInitial } from '../../lib/regions.js';
import { WOM_COUNTERS, amountText, counterLabel, counterShare, guessCounter, readAmount } from '../../lib/xpTiles.js';
import CardHead from '../CardHead.jsx';
import TileIcon from '../TileIcon.jsx';
import LootTotals from './LootTotals.jsx';

const POLL_MS = 60_000;
const regionName = (position) => REGIONS.find((r) => r.key === regionAt(position))?.name ?? '';

/**
 * Region Bingo's XP and EHB tiles, for the organiser: which tiles count
 * themselves and to what, each team's count, and the accounts the site cannot
 * read. The tiles whose names already say it ("4M Cooking XP") are listed with
 * their switch off; any other is picked by hand.
 */
export default function RegionCounters({ game, tiles, teams, active = true }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState({ tileId: '', metric: 'cooking', amount: '' });
  const editable = game.status !== 'finished';

  const load = useCallback(async () => {
    try { setData(await adminXpTiles(game.id)); setError(null); } catch (err) { setError(err.message); }
  }, [game.id]);
  useEffect(() => { if (active) load(); }, [active, load, tiles]);
  useEffect(() => {
    if (!active || game.status !== 'active') return undefined;
    const id = setInterval(() => { if (!document.hidden) load(); }, POLL_MS);
    return () => clearInterval(id);
  }, [active, game.status, load]);

  const byId = useMemo(() => new Map(tiles.map((t) => [t.id, t])), [tiles]);
  const counting = (data?.tiles ?? []).filter((c) => byId.has(c.tile_id));
  const free = tiles.filter((t) => !counting.some((c) => c.tile_id === t.id))
    .sort((a, b) => a.position - b.position);
  const offers = free.map((t) => ({ tile: t, guess: guessCounter(t.name) })).filter((o) => o.guess);
  // One list: the tiles that count, and the ones that could.
  const rows = [
    ...counting.map((c) => ({ tile: byId.get(c.tile_id), on: true, metric: c.metric, target: c.target, teams: c.teams })),
    ...(editable ? offers.map(({ tile, guess }) => ({ tile, on: false, ...guess, teams: [] })) : []),
  ].sort((a, b) => a.tile.position - b.tile.position);
  const others = free.filter((t) => !offers.some((o) => o.tile.id === t.id));
  const teamName = (id) => teams.find((t) => t.id === id)?.name ?? '';

  async function save(list) {
    setBusy(true); setError(null);
    let failed = null;
    for (const [tileId, metric, target] of list) {
      try { await adminSetTileCounter(game.id, tileId, metric, target); } catch (err) { failed = err.message; break; }
    }
    await load();
    if (failed) setError(failed);
    setBusy(false);
    return !failed;
  }

  const target = readAmount(pick.metric, pick.amount);

  return (
    <>
    <section className="card region-counters">
      <CardHead
        title="XP and EHB tiles"
        lead="Switched on, a tile adds up what the whole team gains and completes itself."
        more={'Counting starts when a team opens the region. Each player is read from Wise Old Man then, again about every '
          + 'two hours, and when somebody on the team presses "Update team". The hiscores only change when a player logs out. '
          + 'No screenshots are asked for.'}
      />
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}

      {data && (
        <>
          {rows.length === 0 && <p className="muted">No tile asks for XP or EHB yet. Add one below.</p>}
          {rows.length > 0 && (
            <div className="xp-tiles-bar">
              <p><b>{counting.length}</b> of {rows.length} count by themselves</p>
              {editable && offers.length > 1 && (
                <button type="button" disabled={busy}
                  onClick={() => save(offers.map(({ tile, guess }) => [tile.id, guess.metric, guess.target]))}>
                  Turn all on
                </button>
              )}
            </div>
          )}
          <ul className="xp-tiles-grid">
            {rows.map(({ tile, on, metric, target, teams: progress }) => (
              <li key={tile.id} className={on ? 'on' : undefined}>
                <div className="xp-tiles-head">
                  <span className="xp-tiles-icon"><TileIcon slug={tile.icon} fallback={<span>{tileInitial(tile.name)}</span>} /></span>
                  <span className="xp-tiles-name">
                    <b>{tile.name}</b>
                    <span className="muted">
                      {regionName(tile.position)}{game.region_passive === regionAt(tile.position) ? ', from the start' : ''}
                    </span>
                  </span>
                  <span className="xp-tiles-target">{amountText(metric, target)}{metric === 'ehb' ? ' EHB' : ' XP'}</span>
                  {editable && (
                    <label className="switch">
                      <input type="checkbox" role="switch" checked={on} disabled={busy} aria-label={`Count ${tile.name} by itself`}
                        onChange={() => save([on ? [tile.id, null, null] : [tile.id, metric, target]])} />
                      <span className="switch-track" aria-hidden="true" />
                    </label>
                  )}
                </div>
                {progress.length > 0 && (
                  <div className="xp-tiles-teams">
                    {progress.map((t) => (
                      <div key={t.team_id} className={t.done ? 'done' : undefined}>
                        <span>{teamName(t.team_id)}</span>
                        <span>{t.done ? '✓ ' : ''}{amountText(metric, t.gained)}</span>
                        <i><i style={{ width: `${counterShare({ gained: t.gained, target }) * 100}%` }} /></i>
                      </div>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>

          {editable && others.length > 0 && (
            <details className="region-counters-add">
              <summary>+ Add another tile</summary>
              <div className="row">
                <label className="field"><span>Tile</span>
                  <select value={pick.tileId} onChange={(e) => setPick({ ...pick, tileId: e.target.value })}>
                    <option value="">Choose a tile</option>
                    {others.map((t) => <option key={t.id} value={t.id}>{regionName(t.position)}: {t.name}</option>)}
                  </select>
                </label>
                <label className="field"><span>Counts</span>
                  <select value={pick.metric} onChange={(e) => setPick({ ...pick, metric: e.target.value })}>
                    {WOM_COUNTERS.map((m) => <option key={m.value} value={m.value}>{counterLabel(m.value)}</option>)}
                  </select>
                </label>
                <label className="field"><span>Target</span>
                  <input value={pick.amount} placeholder={pick.metric === 'ehb' ? '80' : '4M'}
                    onChange={(e) => setPick({ ...pick, amount: e.target.value })} />
                </label>
                <button type="button" disabled={busy || !pick.tileId || !target}
                  onClick={async () => { if (await save([[pick.tileId, pick.metric, target]])) setPick({ ...pick, tileId: '', amount: '' }); }}>
                  Add
                </button>
              </div>
            </details>
          )}

          {(data.problems.length > 0 || data.no_name.length > 0) && counting.length > 0 && (
            <div className="region-counters-problems">
              <h3><span aria-hidden="true">⚠ </span>Players the site cannot count</h3>
              <ul>
                {data.problems.map((p) => (
                  <li key={`${p.team_id}${p.rsn}`}>
                    <span><b>{p.player ?? p.rsn}</b>{p.player && p.player !== p.rsn ? ` (${p.rsn})` : ''}, {teamName(p.team_id)}</span>
                    <span className="muted">{p.problem}</span>
                  </li>
                ))}
                {data.no_name.map((p) => (
                  <li key={`${p.team_id}${p.player}`}><span><b>{p.player}</b>, {teamName(p.team_id)}</span><span className="muted">No RuneScape name on the site.</span></li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
    {data && <LootTotals game={game} tiles={tiles} loot={data.loot ?? []} teamName={teamName} onSaved={load} />}
    </>
  );
}
