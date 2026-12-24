import { figureLabel, metricLabel, rankedLabel, setupMetrics, womLabel } from '../../lib/challenge.js';

/**
 * The ranking.
 *
 * One row per entrant, or per team when the event runs in teams — the server
 * decides which (challenge_standings) and answers the same shape either way,
 * so this draws what it is given rather than knowing the rules.
 *
 * A PODIUM, THEN A LIST. It was one run of identical rows -- place, name,
 * figure, bar -- which is correct and reads like a spreadsheet. The top three
 * are what everybody looks at, so they stand on a podium (first in the
 * middle, tallest), and everyone from fourth down is a quiet list under it,
 * with a bar against the leader so "how far behind am I" is still a glance.
 * Your own row is ringed in gold wherever it lands.
 *
 * Nobody is first on nothing: only a figure above zero earns a podium spot or
 * a place number. An event where nobody has scored is just the list, with
 * dashes, and a line saying so.
 *
 * WHERE THE SECOND FIGURE WENT. A challenge can collect two at once: Boss of
 * the Week is the kills on Wise Old Man and the loot the player typed. The
 * deciding figure is the big number; the other sits on the quiet line under
 * the name, with the entrant count in a team event.
 */
export default function ChallengeLadder({
  standings = [], setup, myProfileId = null, myTeamId = null, title = 'Ranking',
}) {
  const hasWom = Boolean(setup?.wom_metric);
  const hasDeclared = Boolean(setup?.declared_label);
  const solo = setup?.solo !== false;
  const unit = setup?.declared_unit ?? null;

  // `ranked_by` is the event's, but a figure it does not collect cannot settle
  // anything: fall back rather than rank on a column of dashes.
  const byWom = setup?.ranked_by === 'wom' ? hasWom : !hasDeclared;

  const rows = standings.map((s) => ({
    s,
    value: (byWom ? s.wom_gained : s.declared) ?? 0,
    // A solo ranking is people and a team ranking is teams, so which row is
    // "yours" is a different question in each.
    mine: solo
      ? Boolean(myProfileId) && s.profile_id === myProfileId
      : Boolean(myTeamId) && s.team_id === myTeamId,
    shown: byWom ? womLabel(s.wom_gained) : figureLabel(s.declared, unit),
    // The figure that is not deciding it, and in teams how many people are
    // behind the number. A count only when there is one: a row the server
    // answered without it is not a row with nobody in it.
    aside: [
      byWom && hasDeclared && `${setup.declared_label} ${figureLabel(s.declared, unit)}`,
      !byWom && hasWom && `${metricLabel(setupMetrics(setup))} ${womLabel(s.wom_gained)}`,
      !solo && Number.isFinite(s.entrants)
        && `${s.entrants} ${s.entrants === 1 ? 'entrant' : 'entrants'}`,
    ].filter(Boolean).join(' · '),
  }));

  // The leading run of rows with a figure, three at most. The server sorts by
  // the figure, so this only ever drops the zeros off the end.
  const podium = [];
  for (const r of rows) {
    if (podium.length === 3 || r.value <= 0) break;
    podium.push(r);
  }
  const rest = rows.slice(podium.length);

  /*
   * The bar is a share of the leader, not of everyone's total: a ranking is
   * read as "how far behind am I", which is a question about the top of it.
   */
  const top = rows.reduce((m, r) => Math.max(m, r.value), 0);

  return (
    <section className="card challenge-ladder" aria-labelledby="challenge-ladder-title">
      <div className="challenge-ladder-head">
        <h2 id="challenge-ladder-title">{title}</h2>
        {(hasWom || hasDeclared) && (
          <p className="ladder-by">Ranked by <strong>{rankedLabel(setup)}</strong></p>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="muted">
          Nothing to show yet — the ranking opens when the event starts.
        </p>
      ) : (
        <>
          {podium.length > 0 ? (
            <ol className="podium">
              {[0, 1, 2].map((slot) => (
                <PodiumSpot key={slot} slot={slot} row={podium[slot]} />
              ))}
            </ol>
          ) : (
            <p className="muted ladder-none">Nobody has scored yet — the top spot is still open.</p>
          )}

          {rest.length > 0 && (
            <ol className="ladder-list" start={podium.length + 1}>
              {rest.map(({ s, value, mine, shown, aside }) => {
                const pct = top > 0 ? Math.round((value / top) * 100) : 0;
                return (
                  <li
                    key={s.profile_id ?? s.team_id ?? s.place}
                    className={`ladder-row${mine ? ' mine' : ''}`}
                  >
                    <span className="ladder-place">{value > 0 ? s.place : '–'}</span>
                    {/* The name truncates, the mark does not: on a phone a long
                        team name ate "(you)" whole, which is the one word on the
                        row a player is looking for. */}
                    <span className="ladder-name">
                      <span className="name">{s.name}</span>
                      {mine && <span className="you-tag">You</span>}
                    </span>
                    <span className="ladder-figure">{shown}</span>
                    {aside && <span className="ladder-sub">{aside}</span>}
                    {top > 0 && (
                      <span className="ladder-bar" aria-hidden="true">
                        <span style={{ width: `${pct}%` }} />
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </>
      )}
    </section>
  );
}

/**
 * One step of the podium. Slot 0 is first and stands in the middle; slots 1
 * and 2 stand either side. The list is in place order for a screen reader and
 * only the CSS `order` puts first in the middle.
 *
 * The medal colour follows the place, not the slot, so a tie for first shows
 * two golds. An empty slot -- an event with only one or two scorers so far --
 * is drawn as an open step rather than left out, so first stays in the middle.
 */
function PodiumSpot({ slot, row }) {
  if (!row) {
    return (
      <li className={`podium-spot slot-${slot} medal-${slot + 1} empty`} aria-hidden="true">
        <span className="podium-name muted">Open</span>
        <span className="podium-base">{slot + 1}</span>
      </li>
    );
  }
  const { s, mine, shown, aside } = row;
  return (
    <li className={`podium-spot slot-${slot} medal-${Math.min(s.place, 3)}${mine ? ' mine' : ''}`}>
      {s.place === 1 && (
        <svg className="podium-crown" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 10H5L3 8z" fill="currentColor" />
        </svg>
      )}
      <span className="podium-name">
        <span className="name">{s.name}</span>
        {mine && <span className="you-tag">You</span>}
      </span>
      <span className="podium-figure" style={{ '--chars': String(shown).length }}>{shown}</span>
      {aside && <span className="podium-sub">{aside}</span>}
      <span className="podium-base" aria-label={`Place ${s.place}`}>{s.place}</span>
    </li>
  );
}
