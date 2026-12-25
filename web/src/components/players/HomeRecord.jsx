import { useEffect, useState } from 'react';
import { playerStats } from '../../lib/supabase.js';
import { achievements, fromServer, ranked, topWithMe, totals } from '../../lib/playerStats.js';
import { SectionTitle } from '../Icon.jsx';
import { PlayerRows, RankTabs, ToEarn, Totals } from './parts.jsx';

/**
 * Home's two sections about the players: this one's own record, and the Hall
 * of fame. Draws nothing until somebody has finished an event, nor when the
 * read fails: neither is what a player came to Home for.
 *
 * `refreshKey` is Home's list of finished events: when that is read again
 * because one just ended, so is this.
 */
export default function HomeRecord({ meId, refreshKey, onOpen }) {
  const [stats, setStats] = useState(null);
  const [by, setBy] = useState('tiles');
  useEffect(() => {
    let live = true;
    playerStats(meId).then((r) => { if (live) setStats(fromServer(r)); }).catch(() => {});
    return () => { live = false; };
  }, [meId, refreshKey]);

  if (!stats?.players.length) return null;
  const mine = stats.player?.events.length ? stats.player : null;
  const next = achievements(mine).left[0];

  return (
    <>
      {mine && (
        <section aria-labelledby="record-title">
          <div className="home-section-head">
            <h3 id="record-title"><SectionTitle icon="award">Your record</SectionTitle></h3>
            <button type="button" className="link" onClick={() => onOpen(meId)}>See all ›</button>
          </div>
          <div className="ps-card">
            <Totals of={totals(mine)} />
            {next && <div className="ps-earn ps-next"><ToEarn item={next} title={`Next: ${next.name}`} /></div>}
          </div>
        </section>
      )}
      <section aria-labelledby="hall-title">
        <div className="home-section-head">
          <h3 id="hall-title"><SectionTitle icon="standings">Hall of fame</SectionTitle></h3>
          <button type="button" className="link" onClick={() => onOpen(null)}>All players ›</button>
        </div>
        <RankTabs by={by} onChange={setBy} />
        <PlayerRows rows={topWithMe(ranked(stats.players, by), meId)} by={by} meId={meId} onOpen={onOpen} />
      </section>
    </>
  );
}
