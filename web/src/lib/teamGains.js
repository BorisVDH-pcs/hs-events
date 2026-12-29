// The "XP and EHB" tab of a Region Bingo: what every team gained since the start.

const TITLES = { overall: 'Total XP', ehb: 'EHB' };

/**
 * One table per number, each with every team, the most first. Equal numbers
 * share a place; a team with nothing yet has none. `share` is of the top team.
 */
export function gainsTables(gains, teams) {
  const byTeam = new Map((gains?.teams ?? []).map((t) => [t.team_id, t]));
  return (gains?.metrics ?? []).map((metric) => {
    const rows = teams
      .map((t) => ({ id: t.id, name: t.name, slot: t.slot, gained: Math.max(0, Number(byTeam.get(t.id)?.[metric]) || 0) }))
      .sort((a, b) => b.gained - a.gained || (a.slot ?? 0) - (b.slot ?? 0));
    const top = rows[0]?.gained ?? 0;
    return {
      metric,
      title: TITLES[metric] ?? metric,
      rows: rows.map((r) => ({
        ...r,
        place: r.gained > 0 ? 1 + rows.filter((o) => o.gained > r.gained).length : null,
        share: top > 0 ? r.gained / top : 0,
      })),
    };
  });
}

/** "just now", "12 min ago", "3 h ago"; null without a time. */
export function readAgo(at, now = Date.now()) {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return null;
  const min = Math.max(0, Math.round((now - t) / 60_000));
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`;
}
