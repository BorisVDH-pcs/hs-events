import { useMemo } from 'react';
import { gainedText, gainsTable, readAgo } from '../../lib/teamGains.js';
import { markerColor } from '../../lib/snakes.js';

/**
 * One number in the standings card (RegionStandings), in place of the points:
 * what each team has gained since the start, the most first. Every team sees
 * every team. Only numbers that say nothing about the tasks belong here: a boss
 * or a single skill would give them away.
 *
 *   gains   { read_at, metrics: ['overall', 'ehb'], teams: [{ team_id, overall, ehb }] }
 *   metric  which of its metrics
 */
export default function TeamGains({ gains, metric, teams, myTeamId }) {
  const rows = useMemo(() => gainsTable(gains, metric, teams), [gains, metric, teams]);
  const read = readAgo(gains.read_at);
  return (
    <>
      <ol className="regions-gains">
        {rows.map((r) => (
          <li key={r.id} className={r.id === myTeamId ? 'mine' : ''}>
            <div className="standings-row">
              <span className="place">{r.place ?? '–'}</span>
              <span className="team">
                <i className="regions-team-swatch" style={{ background: markerColor(r.slot) }} aria-hidden="true" />
                <span>{r.name}{r.id === myTeamId && <span className="muted"> (you)</span>}</span>
              </span>
              <span className="count">{gainedText(metric, r.gained)}</span>
              <span className="bar" aria-hidden="true"><span style={{ width: `${r.share * 100}%` }} /></span>
            </div>
          </li>
        ))}
      </ol>
      <p className="muted regions-gains-note">Gained since the start{read && `, updated ${read}`}. Scores no points.</p>
    </>
  );
}
