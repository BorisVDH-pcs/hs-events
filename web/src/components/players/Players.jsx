import { useEffect, useRef, useState } from 'react';
import { playerStats } from '../../lib/supabase.js';
import {
  achievements, byMode, didText, fromServer, newestFirst, ranked, totals,
} from '../../lib/playerStats.js';
import { ordinal } from '../../lib/history.js';
import { modeLabel } from '../../lib/site.js';
import GameArt from '../GameArt.jsx';
import { SectionTitle } from '../Icon.jsx';
import { Bar, Medal, RankTabs, Ranking, ToEarn, Totals } from './parts.jsx';

/**
 * The players: everybody who finished an event (`id` null), or one of them.
 * Any signed-in player can open any other's page: it holds only results,
 * which Game history already shows to everybody. `fresh` is the key of an
 * achievement just earned, which drops into its place on the page.
 */
export default function Players({ id, meId, onOpen, fresh = null }) {
  // The list has this player's own record above it.
  const asked = id ?? meId;
  const [stats, setStats] = useState(null);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  const [by, setBy] = useState('tiles');

  useEffect(() => {
    let live = true;
    setFailed(false);
    playerStats(asked)
      .then((r) => { if (live) setStats({ asked, ...fromServer(r) }); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [asked, again]);

  // The list is the same whoever was asked about; a page only its own.
  const ready = stats && (id === null || stats.asked === id);
  const mine = stats?.asked === meId && stats.player?.events.length ? stats.player : null;
  const next = achievements(mine).left[0];

  return (
    <section className="home players">
      {id !== null && (
        <nav className="ps-back">
          <button type="button" className="ghost" onClick={() => onOpen(null)}>‹ All players</button>
        </nav>
      )}
      {!ready && (failed ? (
        <p className="error" role="alert">
          The player stats did not load.{' '}
          <button type="button" className="ghost" onClick={() => setAgain((n) => n + 1)}>Try again</button>
        </p>
      ) : <p className="muted">Loading…</p>)}

      {ready && id === null && (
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
          <div className="home-section-head">
            <h3><SectionTitle icon="standings">Hall of fame</SectionTitle></h3>
          </div>
          <p className="muted ps-intro">Press a player to see their page.</p>
          <RankTabs by={by} onChange={setBy} />
          {stats.players.length > 0
            ? <Ranking rows={ranked(stats.players, by)} by={by} meId={meId} onOpen={onOpen} />
            : <p className="muted">Nobody has finished an event yet.</p>}
        </>
      )}
      {ready && id !== null && (stats.player
        ? <PlayerPage player={stats.player} fresh={fresh} />
        : <p className="muted">This player is not there any more.</p>)}
    </section>
  );
}

const MONTH = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' });
const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function PlayerPage({ player, fresh }) {
  const landed = useRef(null);
  useEffect(() => { landed.current?.scrollIntoView({ block: 'center' }); }, [fresh]);
  const sums = totals(player);
  const { all, earned, left } = achievements(player);
  const kinds = byMode(player);

  return (
    <>
      <header className="ps-card ps-hero">
        <div className="ps-who">
          <h2>{player.name}</h2>
          <span>{sums.since ? `Playing since ${MONTH.format(sums.since)}` : 'No finished events yet'}</span>
        </div>
        <Totals of={sums} />
      </header>

      <div className="ps-columns">
        <section aria-labelledby="ps-achievements">
          <div className="home-section-head">
            <h3 id="ps-achievements"><SectionTitle icon="award">Achievements</SectionTitle></h3>
            <span className="ps-of">{earned.length} of {all}</span>
          </div>
          {earned.length > 0 && (
            <ul className="ps-earned">
              {earned.map((a) => (
                <li key={a.key} ref={a.key === fresh ? landed : undefined} className={a.key === fresh ? 'fresh' : undefined}><Medal icon={a.icon} /><strong>{a.name}</strong><span>{a.what}</span></li>
              ))}
            </ul>
          )}
          {left.length > 0 && (
            <div className="ps-card">
              <h4>Still to earn</h4>
              <ul className="ps-lines">{left.map((a) => <li key={a.key} className="ps-earn"><ToEarn item={a} /></li>)}</ul>
            </div>
          )}
        </section>

        {player.events.length > 0 && (
          <div>
            <section aria-labelledby="ps-events">
              <div className="home-section-head">
                <h3 id="ps-events"><SectionTitle icon="history">Events played</SectionTitle></h3>
              </div>
              <ul className="ps-card ps-lines">
                {newestFirst(player.events).map((e) => (
                  <li key={e.gameId} className="ps-event">
                    <span className="home-art"><GameArt game={e} /></span>
                    <div>
                      <strong>{e.gameName}</strong>
                      <span>{didText(e) || modeLabel(e.mode)}</span>
                      <small>{modeLabel(e.mode)}{e.endedAt && ` · ${DAY.format(new Date(e.endedAt))}`}</small>
                    </div>
                    {e.scored && e.place && (
                      <span className={`ps-place${e.won ? ' won' : ''}`}>
                        {ordinal(e.place)}<small>of {e.of}</small>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
            <section aria-labelledby="ps-kinds">
              <div className="home-section-head">
                <h3 id="ps-kinds"><SectionTitle icon="track">By kind of game</SectionTitle></h3>
              </div>
              <ul className="ps-card ps-lines">
                {kinds.map((k) => (
                  <li key={k.mode} className="ps-kind">
                    <span>{modeLabel(k.mode)}</span>
                    <span className="ps-of">{k.played} played · {k.won} won</span>
                    <Bar share={k.played / player.events.length} />
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </div>
    </>
  );
}
