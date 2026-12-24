import { useCallback, useEffect, useState } from 'react';
import { territoryStandings } from '../../lib/supabase.js';
import { teamInitials } from '../../lib/snakes.js';
import { useLiveGame } from '../../hooks/useLiveGame.js';
import LiveWarning from '../LiveWarning.jsx';
import TerritoryStandings from './TerritoryStandings.jsx';

/**
 * The organiser's view of a running conquest: the standings exactly as the
 * server scores them -- the order that decides the winner when the timer runs
 * out. The map itself is one click away under Team screens ("View as").
 *
 * Re-reads on every game event, which every capture, steal and revoke writes,
 * and keeps moving -- and says so -- when the live channel drops.
 */
export default function TerritoryAdminTrack({ game }) {
  const [rows, setRows] = useState([]);
  const [loadError, setLoadError] = useState(null);

  const load = useCallback(async () => {
    try {
      setRows((await territoryStandings(game.id)) ?? []);
      setLoadError(null);
    } catch (err) {
      setLoadError(err.message);
    }
  }, [game.id]);

  useEffect(() => { load(); }, [load]);

  const live = useLiveGame(game.id, load);

  const initials = teamInitials(rows);
  const teams = rows.map((r) => ({
    id: r.team_id, name: r.team_name, slot: r.slot, initial: initials.get(r.team_id),
  }));

  return (
    <section className="card">
      <LiveWarning live={live} />
      {/* TerritoryStandings carries its own "Standings" heading. */}
      {rows.length > 0 && <TerritoryStandings rows={rows} teams={teams} />}
      {loadError && <p className="error">{loadError}</p>}
      <p className="muted">
        One point per place held, plus the bonus for every region held whole.
        A tie goes to the team whose last capture came first.
      </p>
    </section>
  );
}
