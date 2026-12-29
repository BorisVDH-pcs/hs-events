import { useCallback, useEffect, useState } from 'react';
import { adminRegionWom, adminRegionWomRetry, adminSetRegionWom } from '../../lib/supabase.js';
import { regionWomUrl } from '../../lib/challenge.js';
import CardHead from '../CardHead.jsx';
import MetricPicker from '../challenge/MetricPicker.jsx';

const POLL_MS = 15_000;
const MAX_TABS = 40;   // admin_set_region_wom's
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Region Bingo's team competition on Wise Old Man, for the organiser: have one
 * or not, which bosses and skills get a tab, and what is wrong with it if
 * anything is. The site makes it and keeps it in step
 * (20261229250000_region_wom_competition.sql); there is nothing to run here.
 */
export default function RegionWom({ game, confirm, active = true }) {
  const [wom, setWom] = useState(null);
  const [tabs, setTabs] = useState(null);   // null until something is changed
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const running = game.status === 'active';
  const finished = game.status === 'finished';

  const load = useCallback(async () => {
    try { setWom(await adminRegionWom(game.id)); setError(null); } catch (err) { setError(err.message); }
  }, [game.id]);
  useEffect(() => { if (active) load(); }, [active, load, game.status]);
  useEffect(() => {
    if (!active || !running) return undefined;
    const id = setInterval(() => { if (!document.hidden) load(); }, POLL_MS);
    return () => clearInterval(id);
  }, [active, running, load]);

  async function change(call) {
    setBusy(true); setError(null);
    try { setWom(await call()); return true; } catch (err) { setError(err.message); return false; } finally { setBusy(false); }
  }
  async function toggle() {
    if (wom.enabled && wom.competition_id && !(await confirm(
      'The competition is deleted on Wise Old Man. If you switch it on again, a new one starts counting from that moment.',
      { title: 'Delete the competition?', confirmLabel: 'Delete it', danger: true },
    ))) return;
    change(() => adminSetRegionWom(game.id, !wom.enabled, wom.metrics));
  }

  const list = tabs ?? wom?.metrics ?? [];
  const changed = Boolean(tabs) && !same(tabs, wom?.metrics ?? []);
  const id = wom?.competition_id;
  const [label, tone] = !wom || !wom.enabled ? ['Off', '']
    : id ? ['Linked', 'active']
      : wom.problem ? ['Needs attention', 'refused']
        : running ? ['Being made', 'pending'] : ['At the start', ''];

  return (
    <section className="card region-wom">
      <CardHead
        title={<>Wise Old Man competition {wom && <span className={`pill ${tone}`}>{label}</span>}</>}
        lead="A public page where every player can follow boss kills and XP, per team and per player."
        more={'The site makes it when the game starts, with every account of everybody on a team, and keeps the teams, the '
          + 'end time and the tabs the same. It counts from that moment, so its XP differs from a tile, which counts from the '
          + 'opening of its region. Tiles do not use it.'}
      />
      {error && <p className="error" role="alert">{error}</p>}
      {!wom && !error && <p className="muted">Loading…</p>}

      {wom && (
        <>
          {!finished && (
            <div className="switch-row">
              <span className="switch-label">Have a competition for this game</span>
              <label className="switch">
                <input type="checkbox" role="switch" checked={wom.enabled} disabled={busy}
                  aria-label="Have a competition for this game" onChange={toggle} />
                <span className="switch-track" aria-hidden="true" />
              </label>
            </div>
          )}
          {id && (
            <a className="region-wom-link" href={regionWomUrl({ id, metric: wom.metrics[0] })} target="_blank" rel="noreferrer noopener">
              Open the competition ↗
            </a>
          )}
          {wom.enabled && wom.problem && <p className="error">{wom.problem}</p>}
          {wom.enabled && wom.skipped.length > 0 && (
            <p className="muted">Wise Old Man does not accept these names, so they are left out: {wom.skipped.join(', ')}.</p>
          )}
          {wom.enabled && running && (wom.stopped || wom.skipped.length > 0) && (
            <button type="button" className="ghost" disabled={busy} onClick={() => change(() => adminRegionWomRetry(game.id))}>
              {wom.stopped ? 'Make a new one' : 'Try them again'}
            </button>
          )}

          {wom.enabled && !finished && (
            <>
              <h3>Tabs</h3>
              <p className="muted">Players can look up any other boss or skill there with “Preview another metric”.</p>
              <MetricPicker value={list} multiple mixed max={MAX_TABS} disabled={busy} onChange={setTabs} />
              {changed && (
                <div className="row">
                  <button type="button" disabled={busy || list.length === 0}
                    onClick={async () => { if (await change(() => adminSetRegionWom(game.id, true, list))) setTabs(null); }}>
                    Save tabs
                  </button>
                  <button type="button" className="ghost" disabled={busy} onClick={() => setTabs(null)}>Cancel</button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
