import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useGameServer } from '../../lib/gameServer.js';
import { lineUp, teamMs } from '../../lib/eventStart.js';
import { markerColor } from '../../lib/snakes.js';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion.js';
import TeamCrest from '../territory/TeamCrest.jsx';
import { useEscape, useSteps, useStillPage } from './kit.jsx';
import './start.css';

const COUNT_MS = 1000;
const TITLE_MS = 2000;
const MINE_MS = 2600;
const LINE_MS = 2400;

/**
 * An event starting: three, two, one for whoever was waiting (or its name, for
 * whoever comes later that day), every team with its players, the player's own
 * team last, and then all of them in a line. A press ends it.
 *
 * Only shown while useEventStart says so. `onDone` brings the board into view.
 */
export default function EventStart({ game, teams, myTeamId, uid, countdown, onDone }) {
  const { teamRosters } = useGameServer();
  const [roster, setRoster] = useState([]);
  useEffect(() => {
    let live = true;
    // Without the names it is still a start.
    teamRosters(game.id).then((r) => { if (live) setRoster(r ?? []); }).catch(() => {});
    return () => { live = false; };
  }, [game.id, teamRosters]);

  const still = usePrefersReducedMotion();
  const { all, intro } = useMemo(() => lineUp(teams, roster, myTeamId, uid), [teams, roster, myTeamId, uid]);

  // Every moment, and when the next one takes over.
  const acts = useMemo(() => {
    const own = intro.at(-1)?.mine ? 1 : 0;
    return still ? [{ kind: 'title', ms: TITLE_MS }, { kind: 'line', ms: LINE_MS + 1600 }] : [
      ...(countdown ? [3, 2, 1].map((n) => ({ kind: 'count', n, ms: COUNT_MS })) : [{ kind: 'title', ms: TITLE_MS }]),
      ...intro.map((t) => ({ kind: 'team', id: t.id, ms: t.mine ? MINE_MS : teamMs(intro.length - own) })),
      { kind: 'line', ms: LINE_MS },
    ];
  }, [still, countdown, intro.map((t) => t.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const times = useMemo(() => acts.reduce((out, a) => [...out, out.at(-1) + a.ms], [0]), [acts]);
  const step = useSteps(times);
  const act = acts[Math.max(0, step)];

  const end = useRef(onDone);
  end.current = onDone;
  useEffect(() => { if (step >= acts.length) end.current(); }, [step, acts.length]);
  const skip = useMemo(() => () => end.current(), []);
  useEscape(skip);
  useStillPage();

  const team = act?.kind === 'team' ? intro.find((t) => t.id === act.id) : null;
  return createPortal(
    <button
      type="button" className={`start-stage${act?.kind === 'count' ? '' : ' lit'}`} onClick={skip}
      aria-label={`${game.name} has started. Press to go to the board`}
    >
      {act?.kind === 'count' && <b key={act.n} className="start-number">{act.n}</b>}
      {act?.kind === 'title' && (
        <span className="start-title"><strong>{game.name}</strong><span>has started</span></span>
      )}
      {team && (
        <span key={team.id} className={`start-team${team.mine ? ' mine' : ''}`} style={{ '--team': markerColor(team.slot) }}>
          <i className="start-wash" aria-hidden="true" />
          <span className="start-crest"><TeamCrest slot={team.slot} label={team.name[0]} size={132} /></span>
          {team.mine && <em>Your team</em>}
          <strong>{team.name}</strong>
          <span className="start-players">
            {team.players.map((p, i) => <span key={i} className={p.you ? 'you' : undefined} style={{ '--i': i }}>{p.name}</span>)}
            {team.more > 0 && <span style={{ '--i': team.players.length }}>and {team.more} more</span>}
          </span>
        </span>
      )}
      {act?.kind === 'line' && (
        <span className="start-line">
          <span className="start-crests" style={{ '--n': Math.min(all.length, 4) }}>
            {all.map((t, i) => (
              <span key={t.id} style={{ '--i': i }}><TeamCrest slot={t.slot} label={t.name[0]} size={56} /><small>{t.name}</small></span>
            ))}
          </span>
          <strong>Good luck!</strong>
        </span>
      )}
      <span className="start-foot">Tap to skip</span>
    </button>,
    document.body,
  );
}
