import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion.js';
import { enemyWrecks, fleetAfter, myWrecks, newWreck } from '../../lib/sinkings.js';
import { BREAK, HIT, draw } from './sinkScene.js';
import { useSteps } from './kit.jsx';
import './sink.css';

// The hit is on the board first, then the ship is seen, then the board again
// with its squares marked one by one.
const BURN_MS = 900;
const SCENE_MS = 7100;
const DOWN_MS = 2200;

const sound = (file) => new Audio(`${import.meta.env.BASE_URL}audio/${file}.mp3`).play().catch(() => {});

/** Somebody typing, or in a dialog, is not pulled up to the board. */
const busy = () => Boolean(document.activeElement?.matches?.('input, textarea, select')
  || document.querySelector('dialog[open], [role="dialog"], [role="alertdialog"]'));

/**
 * A ship going down, over the board it went down on, for both teams.
 *
 * Worked out by comparing each board with the one before it, like the region
 * moments: it does not matter who fired, and the first board of a game only
 * sets the mark, so nobody is shown yesterday's sinkings.
 *
 *   scope     the game and team; a change starts over
 *   live      false for a game that is not running, or somebody looking in
 *   onSide    ('enemy' | 'fleet') brings that board into view
 *   onBusy    (true | false) whether a ship is going down, for what waits its turn
 *   children  (wreck) => the board on screen. It draws the ship that is going
 *             down as still burning, and holds the scene (see `wreck` below)
 */
export default function Sinkings({
  scope, live, tiles, myShipCells, enemyShots, fleet, teams, myTeamId, muted = false, onSide, onBusy, children,
}) {
  const sides = useMemo(() => ({
    enemy: enemyWrecks(tiles),
    fleet: myWrecks(myShipCells, enemyShots, tiles),
  }), [tiles, myShipCells, enemyShots]);

  const mark = useRef(null);
  const [queue, setQueue] = useState([]);
  // Before the paint, or the ship would show as sunk for one frame first.
  useLayoutEffect(() => {
    const was = mark.current;
    const keys = (side) => sides[side].map((w) => w.key);
    mark.current = { scope, live, enemy: keys('enemy'), fleet: keys('fleet') };
    if (!was || was.scope !== scope) { setQueue((q) => (q.length ? [] : q)); return; }
    // The last ship ends the game, so the board it goes down on is a finished one.
    if (!was.live) return;
    const fresh = ['enemy', 'fleet'].flatMap((side) => {
      const wreck = newWreck(was[side], sides[side]);
      return wreck ? [{ side, wreck, id: `${side}-${wreck.key}-${Date.now()}`, ...fleetAfter(fleet, sides[side], wreck) }] : [];
    });
    if (fresh.length) setQueue((q) => [...q, ...fresh]);
  }, [sides, scope, live, fleet]);

  const now = queue[0] ?? null;
  const tell = useRef(onBusy);
  tell.current = onBusy;
  const some = Boolean(now);
  useLayoutEffect(() => { tell.current?.(some); }, [some]);
  const [phase, setPhase] = useState('burning');
  const box = useRef(null);
  const side = useRef(onSide);
  side.current = onSide;

  useEffect(() => {
    if (!now) return undefined;
    setPhase('burning');
    let id = 0;
    const show = () => {
      // Kept for when somebody is looking.
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', show);
      side.current?.(now.side);
      id = setTimeout(() => {
        // Another page of the game is on screen (a phone): the board has it.
        if (!box.current?.getClientRects().length) { setQueue((q) => q.slice(1)); return; }
        if (!busy()) box.current.scrollIntoView({ block: 'nearest' });
        setPhase('scene');
      }, BURN_MS);
    };
    document.addEventListener('visibilitychange', show);
    show();
    return () => { document.removeEventListener('visibilitychange', show); clearTimeout(id); };
  }, [now?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!now || phase === 'burning') return undefined;
    const id = setTimeout(
      () => (phase === 'scene' ? setPhase('down') : setQueue((q) => q.slice(1))),
      phase === 'scene' ? SCENE_MS : DOWN_MS,
    );
    return () => clearTimeout(id);
  }, [now?.id, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const enemy = teams.find((t) => t.id !== myTeamId)?.name ?? 'The enemy';
  const wreck = now && {
    side: now.side,
    burning: phase !== 'down' ? new Set(now.wreck.cells) : null,
    fresh: phase === 'down' ? now.wreck.cells : [],
    scene: phase === 'scene'
      ? <SinkScene key={now.id} sinking={now} enemy={enemy} muted={muted} onSkip={() => setPhase('down')} />
      : null,
  };
  // Every ship waiting its turn is still burning too.
  if (wreck) {
    for (const q of queue.slice(1)) {
      if (q.side !== now.side) continue;
      wreck.burning = new Set([...(wreck.burning ?? []), ...q.wreck.cells]);
    }
  }
  return <div ref={box} className="sink-box">{children(wreck)}</div>;
}

/** The ship itself, opening out of its own squares. A press ends it. */
function SinkScene({ sinking, enemy, muted, onSkip }) {
  const { side, wreck, ships, left } = sinking;
  const mine = side === 'fleet';
  const size = wreck.cells.length;
  const still = usePrefersReducedMotion();
  const canvas = useRef(null);
  const quiet = useRef(muted);
  quiet.current = muted;
  const words = useSteps([still ? 0 : SCENE_MS - 6100, SCENE_MS - 550]);

  // Where it comes out of: the ship's squares, as insets of the board.
  const [from, setFrom] = useState(null);
  useLayoutEffect(() => {
    const board = canvas.current.closest('.board');
    const cells = [...board.querySelectorAll('.cell')];
    const at = wreck.cells.map((p) => cells[p - 1]?.getBoundingClientRect()).filter(Boolean);
    if (!at.length) return;
    const b = board.getBoundingClientRect();
    setFrom({
      '--t': `${at[0].top - b.top}px`, '--l': `${at[0].left - b.left}px`,
      '--r': `${b.right - at.at(-1).right}px`, '--b': `${b.bottom - at.at(-1).bottom}px`,
    });
  }, [wreck]);

  useEffect(() => {
    const cv = canvas.current;
    const c = cv.getContext('2d');
    const look = { size, color: mine ? '#ff6b5e' : '#64b5ff' };
    const frame = (t) => {
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      const d = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) {
        cv.width = Math.round(w * d);
        cv.height = Math.round(h * d);
      }
      c.setTransform(d, 0, 0, d, 0, 0);
      draw(c, w, h, t, look);
    };
    // Less motion asked for: one picture of it, half under.
    if (still) { frame(BREAK + 1.7); return undefined; }

    const t0 = performance.now();
    const cues = [[HIT, 'kaboooom'], [BREAK + 1.6, 'sploosh']];
    let raf = 0;
    const go = () => {
      const t = (performance.now() - t0) / 1000;
      frame(t);
      if (cues.length && t > cues[0][0]) {
        const [, file] = cues.shift();
        if (!quiet.current) sound(file);
      }
      raf = requestAnimationFrame(go);
    };
    go();
    return () => cancelAnimationFrame(raf);
  }, [size, mine, still]);

  return (
    <button
      type="button" className={`sink-scene${mine ? ' mine' : ''}${words >= 1 ? ' closing' : ''}`} style={from ?? undefined}
      onClick={onSkip} aria-label={`${mine ? 'Ship lost' : 'Ship sunk'}. Press to go back to the board`}
    >
      <canvas ref={canvas} />
      {words >= 0 && (
        <span className="sink-words" role="status">
          <strong>{mine ? 'Ship lost!' : 'Ship sunk!'}</strong>
          <span>{mine ? `${enemy} sank your ship of ${size}` : `Your team sank a ship of ${size}`}</span>
          {ships.length > 0 && (
            <>
              <span className="sink-fleet" aria-hidden="true">
                {ships.map((s, i) => (
                  <i key={i} className={s.state}>{Array.from({ length: s.size }, (_, k) => <b key={k} />)}</i>
                ))}
              </span>
              <span>{leftWords(mine, left)}</span>
            </>
          )}
        </span>
      )}
    </button>
  );
}

function leftWords(mine, left) {
  const ships = `${left} ${left === 1 ? 'ship' : 'ships'}`;
  if (mine) return left ? `You have ${ships} left` : 'That was your last ship';
  return left ? `${ships} to go` : 'That was their last ship';
}
