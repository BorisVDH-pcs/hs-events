import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminSetTileCounter, adminXpTiles } from '../../lib/supabase.js';
import { REGIONS, regionAt } from '../../lib/regions.js';
import { WOM_COUNTERS, amountText, counterLabel, guessCounter, readAmount } from '../../lib/xpTiles.js';
import CardHead from '../CardHead.jsx';

const POLL_MS = 60_000;
const regionName = (position) => REGIONS.find((r) => r.key === regionAt(position))?.name ?? '';

/**
 * Region Bingo's XP and EHB tiles, for the organiser: which tiles count
 * themselves and to what, each team's count, and the accounts the site cannot
 * read. The tiles whose names already say it ("4M Cooking XP") are offered in
 * one press; any other is picked by hand.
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
    <section className="card region-counters">
      <CardHead
        title="XP and EHB tiles"
        lead="These tiles count what the whole team gains and complete themselves."
        more={'Counting starts when a team opens the region. Each player is read from Wise Old Man then, again about every '
          + 'two hours, and when they press "Update me". The hiscores only change when a player logs out. '
          + 'Screenshots still work on these tiles.'}
      />
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}

      {data && (
        <>
          {editable && offers.length > 0 && (
            <div className="region-counters-offer">
              <p>
                {offers.length === 1 ? 'This tile looks' : `These ${offers.length} tiles look`} like {offers.length === 1 ? 'one' : 'ones'} the site can count:
              </p>
              <ul>
                {offers.map(({ tile, guess }) => (
                  <li key={tile.id}>
                    <span><b>{tile.name}</b> <span className="muted">{regionName(tile.position)}</span></span>
                    <span>{amountText(guess.metric, guess.target)} {counterLabel(guess.metric)}</span>
                  </li>
                ))}
              </ul>
              <button type="button" disabled={busy}
                onClick={() => save(offers.map(({ tile, guess }) => [tile.id, guess.metric, guess.target]))}>
                {offers.length === 1 ? 'Let it count by itself' : 'Let them all count by themselves'}
              </button>
            </div>
          )}

          {counting.length === 0 && offers.length === 0 && <p className="muted">No tile counts by itself yet.</p>}
          {counting.length > 0 && (
            <ul className="region-counters-list">
              {counting.map((c) => {
                const tile = byId.get(c.tile_id);
                return (
                  <li key={c.tile_id}>
                    <div className="region-counters-head">
                      <span><b>{tile.name}</b> <span className="muted">{regionName(tile.position)}</span></span>
                      <span className="region-counters-target">{amountText(c.metric, c.target)} {counterLabel(c.metric)}</span>
                      {editable && (
                        <button type="button" className="ghost" disabled={busy} aria-label={`Stop counting ${tile.name}`}
                          onClick={() => save([[c.tile_id, null, null]])}>Stop</button>
                      )}
                    </div>
                    {c.teams.map((t) => (
                      <p key={t.team_id} className="region-counters-team">
                        <span>{teamName(t.team_id)}</span>
                        <span>{t.done ? '✓ ' : ''}{amountText(c.metric, t.gained)}</span>
                      </p>
                    ))}
                  </li>
                );
              })}
            </ul>
          )}

          {editable && free.length > 0 && (
            <details className="region-counters-add">
              <summary>Add another tile</summary>
              <div className="row">
                <label className="field"><span>Tile</span>
                  <select value={pick.tileId} onChange={(e) => setPick({ ...pick, tileId: e.target.value })}>
                    <option value="">Choose a tile</option>
                    {free.map((t) => <option key={t.id} value={t.id}>{regionName(t.position)}: {t.name}</option>)}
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
              <h3>These players are not counted</h3>
              <ul>
                {data.problems.map((p) => (
                  <li key={`${p.team_id}${p.rsn}`}>
                    <b>{p.player ?? p.rsn}</b>{p.player && p.player !== p.rsn ? ` (${p.rsn})` : ''}, {teamName(p.team_id)}: {p.problem}
                  </li>
                ))}
                {data.no_name.map((p) => (
                  <li key={`${p.team_id}${p.player}`}><b>{p.player}</b>, {teamName(p.team_id)}: no RuneScape name on the site.</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
