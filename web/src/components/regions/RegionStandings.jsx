import { useMemo, useState } from 'react';
import { regionByKey } from '../../lib/regions.js';
import { markerColor } from '../../lib/snakes.js';
import { useGlide } from '../fun/Lead.jsx';
import './regions.css';
import { SectionTitle } from '../Icon.jsx';
import { gainsTitle } from '../../lib/teamGains.js';
import TeamGains from './TeamGains.jsx';

/**
 * Every team, most points first; a tie goes to whoever got there first --
 * the server's order (regions_standings), so the top row is always who would
 * win if the game ended now.
 *
 * Under each team: the regions it has opened, a tick on the complete ones.
 * A player gets only their own team's regions until the game is over; the
 * server leaves the others' lists empty (20261226230000). An organiser's
 * console gets them all.
 *
 *   rows      regions_standings rows
 *   onFind    optional: press a region chip to look at it on the map
 *   gains     optional: what each team gained (TeamGains), a tab per number
 */
export default function RegionStandings({ rows, myTeamId, onFind, title = 'Standings', gains = null }) {
  const [metric, setMetric] = useState(null);
  const teams = useMemo(() => rows.map((r) => ({ id: r.team_id, name: r.team_name, slot: r.slot })), [rows]);
  const list = useGlide(rows.map((r) => r.team_id));
  const top = Math.max(1, ...rows.map((r) => r.points ?? 0));
  return (
    <section className="bingo-standings stats-panel regions-standings" aria-labelledby="regions-standings-title">
      <h2 id="regions-standings-title"><SectionTitle icon="standings">{title}</SectionTitle></h2>
      {gains && rows.length > 0 && (
        <div className="tabs regions-standings-tabs" role="group" aria-label="Rank the teams by">
          {[null, ...gains.metrics].map((m) => (
            <button key={m ?? 'points'} type="button" className={m === metric ? 'on' : ''} aria-pressed={m === metric} onClick={() => setMetric(m)}>
              {m ? gainsTitle(m) : 'Points'}
            </button>
          ))}
        </div>
      )}
      {rows.length === 0 ? (
        <p className="muted">No teams yet.</p>
      ) : gains && metric ? (
        <TeamGains gains={gains} metric={metric} teams={teams} myTeamId={myTeamId} />
      ) : (
        <ol ref={list}>
          {rows.map((s) => {
            const mine = s.team_id === myTeamId;
            const complete = new Set(s.regions_complete ?? []);
            return (
              <li key={s.team_id} data-row={s.team_id} className={mine ? 'mine' : ''}>
                <div className="standings-row">
                  <span className="place">{s.points > 0 ? s.place : '–'}</span>
                  <span className="team">
                    <i className="regions-team-swatch" style={{ background: markerColor(s.slot) }} aria-hidden="true" />
                    {s.team_name}
                    {mine && <span className="muted"> (you)</span>}
                  </span>
                  <span className="count">{s.points} {s.points === 1 ? 'pt' : 'pts'}</span>
                  <span className="bar" aria-hidden="true">
                    <span style={{ width: `${((s.points ?? 0) / top) * 100}%` }} />
                  </span>
                </div>
                <p className="regions-standings-regions">
                  {(s.regions_open ?? []).length === 0 ? (
                    <span className="muted">{s.needs_start ? 'No region yet' : ''}</span>
                  ) : (
                    s.regions_open.map((key) => {
                      const name = regionByKey.get(key)?.name ?? key;
                      const label = complete.has(key) ? `${name} ✓` : name;
                      return onFind ? (
                        <button
                          key={key} type="button"
                          className={`regions-chip${complete.has(key) ? ' complete' : ''}`}
                          onClick={() => onFind(key)}
                        >
                          {label}
                        </button>
                      ) : (
                        <span key={key} className={`regions-chip${complete.has(key) ? ' complete' : ''}`}>{label}</span>
                      );
                    })
                  )}
                  {s.needs_start && (s.regions_open ?? []).length > 0 && <span className="muted">No first region yet</span>}
                  {s.picks > 0 && <span className="regions-chip pick">{s.picks === 1 ? '1 pick' : `${s.picks} picks`} to spend</span>}
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
