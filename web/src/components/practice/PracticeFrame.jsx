import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { GameServerContext, LIVE_SERVER } from '../../lib/gameServer.js';
import Icon, { SectionTitle } from '../Icon.jsx';
import { Sheet, useNarrow } from '../PhoneSheet.jsx';
import part from '../part.jsx';
import useEventStart from '../../hooks/useEventStart.js';
import './practice.css';

const EventStart = part(() => import('../fun/EventStart.jsx'));

/** What a made-up screenshot looks like, or the picture that was picked. */
function urlFor(file, label) {
  if (file) return URL.createObjectURL(file);
  const words = label.replace(/[<>&]/g, '');
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">
    <rect width="320" height="200" fill="#2a2a2c"/><g font-family="system-ui" text-anchor="middle">
    <text x="160" y="96" fill="#8a8a8f" font-size="16">Practice screenshot</text>
    <text x="160" y="124" fill="#f2c14e" font-size="13">${words}</text></g></svg>`)}`;
}

/** Nothing a screen asks for gets past a practice game, whether it has an answer to it or not. */
const REFUSED = Object.fromEntries(Object.keys(LIVE_SERVER).map((name) => [name, async () => {
  throw new Error('That is not part of a practice game.');
}]));

/**
 * One practice game being played: the made-up event (lib/*Practice.js), whose
 * screen it is seen from, and what redraws it.
 *
 *   create   createPractice of that game
 *   start    ('random' | 'start' | 'halfway' | 'late') another game
 *   running  it can still be played
 *   version  goes up when the game changed: it changes in place
 */
export function usePractice(create) {
  const [sim, setSim] = useState(() => create({ stage: 'random', urlFor }));
  const [teamId, setTeamId] = useState(sim.me);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const start = useCallback((stage) => {
    setSim(create({ stage, urlFor }));
    window.scrollTo({ top: 0 });
  }, [create]);

  // The clock runs on while nobody presses anything, and time may run out
  // between drawing a button and pressing it.
  const [, tick] = useState(0);
  const { status, ends_at: endsAt } = sim.game;
  const timed = status === 'active' && Boolean(endsAt);
  useEffect(() => {
    if (!timed) return undefined;
    const id = setTimeout(() => tick((n) => n + 1), Math.min(2 ** 31 - 1, Math.max(0, Date.parse(endsAt) - Date.now())));
    return () => clearTimeout(id);
  }, [timed, endsAt]);
  const running = status === 'active' && (!timed || Date.parse(endsAt) > Date.now());

  return { sim, teamId, setTeamId, version, refresh, start, running };
}

/** Applause in a practice game: a teammate joins in a moment later. For `cheers` of a game's screen. */
export function useCheers({ sim, teamId, version, refresh }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => sim.cheersFor(teamId), [sim, teamId, version]);
  const send = useCallback((tileId, emoji) => {
    sim.cheer(teamId, tileId, emoji);
    refresh();
    setTimeout(() => { sim.cheer(teamId, tileId, emoji, sim.mate(teamId)); refresh(); }, 1100);
  }, [sim, teamId, refresh]);
  return useMemo(() => ({ list, send }), [list, send]);
}

/**
 * What goes around every practice game: the bar that says nothing is saved, and
 * the controls that make things happen. Those are a card in the game's right
 * column, or on a phone a sheet, so that nothing lies over the game.
 *
 * Nothing leaves the page and nothing is kept: see lib/practice.js.
 *
 *   practice     usePractice
 *   game         the game as it is drawn now
 *   rows         what can be made to happen, [{ icon, label, run, off }]; anything else is skipped
 *   lead         more controls, above those
 *   heading      what `rows` is called
 *   sheet        the controls as a sheet on a wide screen too, where the game has no column for them yet
 *   onLeave      back to where it was opened
 *   switchTeams  also offer the other teams' screens (the harness)
 *   onStart      another game was started
 *   children     ({ side, tileTools(finish, { off, brief, one }) }) => the game's own screen
 */
export default function PracticeFrame({
  practice, game, rows, lead = null, heading = 'Make it happen', sheet = false, onLeave, switchTeams, onStart, children,
}) {
  const { sim, teamId, setTeamId, refresh, start, running } = practice;
  const [open, setOpen] = useState(false);
  const narrow = useNarrow();
  const inSheet = narrow || sheet;

  const server = useMemo(() => ({ ...REFUSED, ...sim.serverFor(teamId) }), [sim, teamId]);

  // A game begun at the start has the opening of one.
  const opening = useEventStart({ game, enabled: true, within: 60_000 });

  // A press puts the sheet away, so that what it did can be seen.
  const press = (fn) => () => { setOpen(false); fn(); refresh(); };
  const shown = rows.filter(Boolean);

  const tileTools = (finish, { off = false, brief = false, one = null } = {}) => (
    <div className="practice-tools">
      <button type="button" disabled={off} onClick={() => { finish(); refresh(); }}>Finish this task</button>
      {one && <button type="button" className="ghost" disabled={off} onClick={() => { one(); refresh(); }}>Hand in one</button>}
      <span className="muted">
        Practice only: no screenshot needed.{!brief && ' Uploading one works too, and stays on this device.'}
      </span>
    </div>
  );

  const controls = (
    <div className="practice-controls">
      {lead}
      {shown.length > 0 ? (
        <>
          <h3>{heading}</h3>
          <ul>
            {shown.map(({ icon, label, run, off = false }) => (
              <li key={label}>
                <button type="button" disabled={off} onClick={press(run)}>
                  <span className="icon"><Icon name={icon} size={20} /></span>
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : !running && <p className="muted">This game is over. Start another one:</p>}
      <h3>New game</h3>
      <div className="practice-choice">
        {[['random', 'Random'], ['start', 'Start'], ['halfway', 'Halfway'], ['late', 'Late']].map(([stage, label]) => (
          <button key={stage} type="button" onClick={press(() => { start(stage); onStart?.(); })}>{label}</button>
        ))}
      </div>
    </div>
  );

  return (
    <GameServerContext.Provider value={server}>
      <div className="practice-bar" role="region" aria-label="Practice game">
        <p>{narrow ? 'Nothing is saved' : <><b>Practice game</b> Only you see this, and nothing is saved.</>}</p>
        {inSheet && <button type="button" className="ghost" onClick={() => setOpen(true)}>Controls</button>}
        {switchTeams && (
          <select aria-label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            {sim.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        )}
        {onLeave && <button type="button" className="ghost" onClick={onLeave}>Leave</button>}
      </div>
      {open && inSheet && (
        <Sheet label="Practice controls" onClose={() => setOpen(false)}>
          <div className="sheet-head">
            <h2><SectionTitle icon="configure">Practice controls</SectionTitle></h2>
            <button type="button" className="ghost" onClick={() => setOpen(false)}>Close</button>
          </div>
          {controls}
        </Sheet>
      )}
      {opening.show && (
        <Suspense fallback={null}>
          <EventStart
            game={game} teams={sim.teams} myTeamId={teamId} uid={`${teamId}-0`} countdown onDone={opening.done}
          />
        </Suspense>
      )}
      <div className={`game-body practice${opening.landing ? ' just-started' : ''}`}>
        {children({
          tileTools,
          side: inSheet ? null : (
            <section className="bingo-tile-panel practice-side" aria-labelledby="practice-title">
              <h2 id="practice-title"><SectionTitle icon="configure">Practice controls</SectionTitle></h2>
              {controls}
            </section>
          ),
        })}
      </div>
    </GameServerContext.Provider>
  );
}
