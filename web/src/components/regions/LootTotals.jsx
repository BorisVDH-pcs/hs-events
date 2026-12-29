import { useState } from 'react';
import { adminSetRegionLoot } from '../../lib/supabase.js';
import { millionsLabel, millionsToTenths } from '../../lib/millions.js';
import { REGIONS, regionAt } from '../../lib/regions.js';
import { amountText, counterShare, fromTenths } from '../../lib/xpTiles.js';
import CardHead from '../CardHead.jsx';
import TileIcon from '../TileIcon.jsx';

/** The smallest drop Dink counts, unless the organiser says otherwise: 10M. */
const DEFAULT_MIN = 100;

/**
 * Region Bingo's GP tiles, for the organiser: regions whose GP tiles share one
 * total, and whether Dink's drops go on it. `loot` is that part of admin_xp_tiles.
 */
export default function LootTotals({ game, tiles, loot, teamName, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const editable = game.status !== 'finished';
  const running = game.status === 'active';

  const groups = REGIONS.map((r) => ({
    ...r,
    tiles: tiles.filter((t) => t.completion === 'value' && regionAt(t.position) === r.key)
      .sort((a, b) => a.required_evidence - b.required_evidence),
    on: loot.find((l) => l.region === r.key) ?? null,
  })).filter((g) => g.tiles.length);
  if (!groups.length) return null;

  async function save(region, shared, min) {
    setBusy(true); setError(null);
    try { await adminSetRegionLoot(game.id, region, shared, min); await onSaved(); } catch (err) { setError(err.message); }
    setBusy(false);
  }

  const card = (g) => {
    const top = fromTenths(g.tiles.at(-1).required_evidence);
    const alone = g.tiles.length === 1;
    const lines = [
      !alone && {
        label: 'One total for all of them', hint: 'A drop handed in on one counts for every tile here.',
        on: Boolean(g.on), off: running && Boolean(g.on), flip: () => save(g.key, !g.on, g.on ? null : DEFAULT_MIN),
      },
      (g.on || alone) && {
        label: 'Dink adds drops by itself', hint: 'From anywhere in the game: Dink does not say which region.',
        on: g.on?.dink_min != null,
        flip: () => (g.on?.dink_min != null
          // A tile on its own needs no shared total, so without Dink nothing is left to keep.
          ? save(g.key, !alone || running, null) : save(g.key, true, DEFAULT_MIN)),
      },
    ].filter(Boolean);
    return (
      <li key={g.key} className={g.on ? 'on' : undefined}>
        <div className="xp-tiles-head">
          <span className="xp-tiles-icon"><TileIcon slug="coins" fallback={<span>GP</span>} /></span>
          <span className="xp-tiles-name">
            <b>{g.name}</b>
            <span className="muted">{g.tiles.map((t) => amountText('gp', fromTenths(t.required_evidence))).join(' · ')}</span>
          </span>
        </div>
        {lines.map((l) => (
          <div key={l.label} className="loot-line">
            <span><b>{l.label}</b><span className="muted">{l.hint}</span></span>
            <label className="switch">
              <input type="checkbox" role="switch" checked={l.on} disabled={busy || !editable || l.off}
                aria-label={`${g.name}: ${l.label}`} onChange={l.flip} />
              <span className="switch-track" aria-hidden="true" />
            </label>
          </div>
        ))}
        {g.on?.dink_min != null && (
          <Smallest key={g.on.dink_min} value={g.on.dink_min} disabled={busy || !editable} region={g.name}
            onSave={(min) => save(g.key, true, min)} />
        )}
        {g.on?.dink_min != null && g.on.dink_gp && game.hidden && (
          <p className="muted">Test game: Dink counts from {g.on.dink_gp.toLocaleString('en-GB')} GP here.</p>
        )}
        {g.on?.teams.length > 0 && (
          <div className="xp-tiles-teams">
            {g.on.teams.map((t) => {
              const gained = fromTenths(t.total);
              return (
                <div key={t.team_id} className={gained >= top ? 'done' : undefined}>
                  <span>{teamName(t.team_id)}</span>
                  <span>{amountText('gp', gained)}</span>
                  <i><i style={{ width: `${counterShare({ gained, target: top }) * 100}%` }} /></i>
                </div>
              );
            })}
          </div>
        )}
      </li>
    );
  };

  const several = groups.filter((g) => g.tiles.length > 1);
  const single = groups.filter((g) => g.tiles.length === 1);
  return (
    <section className="card region-counters">
      <CardHead
        title="GP tiles"
        lead="The GP tiles of one region can share a total. Each is done when the total reaches it."
        more={'Only tiles with the rule "Total value in millions" are here. Players hand in a screenshot and type what it was worth, or Dink sends it. '
          + 'A drop handed in by hand that Dink sent too counts twice: take one of them back under Evidence.'}
      />
      {error && <p className="error" role="alert">{error}</p>}
      {!game.plugin_drops && groups.some((g) => g.on?.dink_min != null) && (
        <p className="error">Dink is switched off for this event. Switch it on under Overview.</p>
      )}
      {several.length > 0 && <ul className="xp-tiles-grid">{several.map(card)}</ul>}
      {single.length > 0 && (
        <details className="region-counters-add" open={several.length === 0 || single.some((g) => g.on)}>
          <summary>Regions with one GP tile ({single.length})</summary>
          <ul className="xp-tiles-grid">{single.map(card)}</ul>
        </details>
      )}
    </section>
  );
}

function Smallest({ value, disabled, region, onSave }) {
  const [text, setText] = useState(millionsLabel(value));
  const min = millionsToTenths(text);
  const good = min !== null && min >= 1 && min <= 10000;
  return (
    <div className="loot-line">
      <label htmlFor={`loot-min-${region}`}><b>Smallest drop, in millions</b></label>
      <span className="loot-min">
        <input id={`loot-min-${region}`} inputMode="decimal" value={text} disabled={disabled} aria-invalid={!good || undefined}
          onChange={(e) => setText(e.target.value)} />
        {min !== value && <button type="button" disabled={disabled || !good} onClick={() => onSave(min)}>Save</button>}
      </span>
    </div>
  );
}
