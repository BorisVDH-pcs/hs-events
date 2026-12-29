import { useEffect, useMemo, useRef, useState } from 'react';
import {
  EAST, LABEL_AT, WEST, WESTERN, WHOLE, WORLD, mainBox,
} from '../../lib/regionWorld.js';
import { tileState } from '../../lib/bingo.js';
import { tileProgressText } from '../../lib/tileProgress.js';
import { counterShare, counterText } from '../../lib/xpTiles.js';
import { REGIONS, pts, regionStatus, tileInitial } from '../../lib/regions.js';
import { markerColor } from '../../lib/snakes.js';
import TileIcon from '../TileIcon.jsx';
import { isFull } from '../../lib/regionMoments.js';
import RegionCrown from './RegionCrown.jsx';
import RegionBar from './RegionBar.jsx';
import useRegionAreas from './useRegionAreas.js';
import './moments.css';

const IMG = `${import.meta.env.BASE_URL}${WORLD.src}`;
// Shorter names for the map itself, where every letter costs space.
const SHORT = { fremennik: 'Fremennik', kourend: 'Kourend', desert: 'Desert' };
// On-screen sizes in CSS pixels; the SVG is drawn in map pixels, so each is
// multiplied by the scale `k`. Names shrink with the map, but never below
// what a phone can read.
const NAME = 13.5;
const SMALL_NAME = 11.5;
const DOT = 4.2;
// Below this width (a phone) the world is shown in two parts.
const ONE_PIECE_FROM = 560;
// Past this many opened regions the list beside the western part drops its
// bars, so it stays as short as the map next to it.
const BARS_UP_TO = 5;
// The zoom: how long it takes, and the least of the world it ever shows (a
// small region would otherwise fill the frame with a few blurry pixels).
const ZOOM_MS = 700;
const MIN_VIEW = 760;
const NONE = new Set();
const NOBODY = new Map();

// Each region's own colour, washed over its corner of the map when the team
// steps into it: meadow, stone, wheat, ice, blood, swamp, sand, lava,
// crystal, royal blue, sun-baked clay.
export const REGION_TINT = {
  misthalin: '#86b84e',
  asgarnia: '#a9bccf',
  kandarin: '#d2bb5c',
  fremennik: '#93d4ff',
  wilderness: '#d9533d',
  morytania: '#9474c9',
  desert: '#ecb95c',
  karamja: '#ff8a3d',
  tirannwn: '#5fd6bb',
  kourend: '#8494e6',
  varlamore: '#e8875c',
};

/**
 * The world map, cut into the eleven Leagues regions -- the
 * real OSRS map, with nothing smaller than a region on it, so it needs no pan:
 * the whole world is in view. A phone shows it in two parts, the main lands
 * above Kourend and Varlamore, with the team's regions listed beside those.
 *
 * Bright means opened. A region my team has not opened is dimmed and washed in
 * its own colour; one it has opened shows the real map inside a light edge,
 * with its points towards the line and a tick once it is over it. The regions
 * a team may open now have a gold edge and a gold name. The dots under a name
 * are the teams that opened it, once the game is over.
 *
 * STEPPING IN. `focus` names a region whose tasks the team can see (one it
 * opened, or any once the game is over): the map flies into it, darkens the
 * rest of the world, washes the region in its own colour and lays its tasks
 * over it as cards. The frame grows taller when the cards need it (a phone),
 * and the view always fits the frame, so the region is never cut off. Press a
 * neighbour to fly there, or "World map" (or Esc, in RegionsGame) to fly out.
 *
 *   view       fromServer() in lib/regions.js
 *   pickable   Set of region keys my team may open right now
 *   presence   Map region key -> [team], the dots: the teams that opened it
 *   focus      region key to step into, or null for the world
 *   activeTile the task open in the side panel, outlined among the cards
 *
 *   opening    the region that was opened just now: stepping into it is the
 *              whole show (moments.css), which a press cuts short
 *   ping       { key, id, color }: a region to light up for a moment, again for
 *              every new id (the replay)
 *   crowned    { key, id }: the crown of this region falls into place now. Every
 *              region done to the last task wears one
 *   still      a picture of a finished game: nothing on it can be pressed
 *
 * The organiser's builder (RegionBuilderMap) draws the same map with its own
 * words and cards:
 *   describe   (region) => { sub, words }: the line under a name, and the
 *              tooltip, in place of a team's progress
 *   renderZoom (region) => what to lay over a region stepped into, in place
 *              of a team's task cards (ZoomHead gives it the same heading)
 *   aside      what a phone shows beside Kourend and Varlamore, in place of
 *              the team's regions
 */
export default function RegionMap({
  view, pickable = NONE, presence = NOBODY, selected, onSelect, finished,
  focus = null, activeTile = null, onTile, onBack, describe = null, renderZoom = null,
  aside = null, still = false, opening = null, ping = null, crowned = null,
}) {
  const wrapRef = useRef(null);
  const areas = useRegionAreas();
  const [size, setSize] = useState({ w: 900, h: 456 });
  const [hovered, setHovered] = useState(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setSize({ w: width, h: height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Where to fly for each region, read off its outline. Worked out from the numbers
  // rather than measured (getBBox), which a page still in the background can
  // answer with zeros.
  const boxes = useMemo(() => (areas
    ? Object.fromEntries(Object.entries(areas.regions ?? {}).map(([key, d]) => [key, mainBox(d)]))
    : null), [areas]);

  const zoomed = Boolean(focus && boxes?.[focus]);
  const split = size.w < ONE_PIECE_FROM;
  const home = split ? EAST : WHOLE;
  const vb = useFlight(zoomed ? boxes[focus] : null, home, size);
  const veil = areas ? `M0 0H${WORLD.width}V${WORLD.height}H0Z${areas.all}` : null;

  const regions = useMemo(() => REGIONS.map((r) => {
    const reg = view.regions.get(r.key);
    return { ...reg, status: regionStatus(reg) };
  }), [view]);
  const isOpening = Boolean(focus) && opening === focus;
  const [skipped, setSkipped] = useState(false);
  useEffect(() => setSkipped(false), [isOpening]);
  const inFocus = focus ? view.regions.get(focus) : null;

  const keyFrom = (e) => e.target.closest?.('[data-region]')?.getAttribute('data-region') ?? null;

  // One picture of the world through `box`: the whole of it, or on a phone
  // one of its two parts. `shape` keeps its height before a region is opened.
  const part = (box, home_, shape, words) => {
    const k = box.w / Math.max(1, home_ === WEST ? (size.w * WEST.w) / EAST.w : size.w); // map px per screen px
    const name = Math.min(NAME, Math.max(SMALL_NAME, size.w / 62)) * k;
    // Pressable in one part only, or a keyboard would meet each region twice.
    const mine = (r) => !split || Boolean(focus) || WESTERN.has(r.key) === (home_ === WEST);
    const shown = regions.filter((r) => areas?.regions[r.key] && mine(r));
    return (
      <svg
        viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} preserveAspectRatio="xMidYMid meet"
        style={shape ? { aspectRatio: `${shape.w} / ${shape.h}` } : undefined}
        role="group" aria-label={inFocus ? `Map of ${inFocus.name}` : words}
      >
        <rect x={-WORLD.width} y={-WORLD.height} width={WORLD.width * 3} height={WORLD.height * 3} className="regions-sea" />
        <image href={IMG} x="0" y="0" width={WORLD.width} height={WORLD.height} />
        {veil && <path d={veil} className="regions-veil" fillRule="evenodd" />}

        {shown.map((r) => {
          const label = describe
            ? `${r.name}: ${describe(r).words}`
            : `${r.name}: ${statusWords(r, finished)}${pickable.has(r.key) ? ' — you can open it' : ''}`;
          return (
            <path
              key={r.key}
              d={areas.regions[r.key]}
              data-region={r.key}
              fillRule="evenodd"
              vectorEffect="non-scaling-stroke"
              style={{ '--tint': REGION_TINT[r.key] }}
              className={[
                'regions-area', r.status,
                hovered === r.key && 'hovered',
                focus === r.key && 'focus',
              ].filter(Boolean).join(' ')}
              role={still ? 'img' : 'button'}
              tabIndex={still || focus === r.key ? -1 : 0}
              aria-label={label}
              aria-pressed={still ? undefined : selected === r.key}
              onClick={() => { if (focus !== r.key) onSelect(r.key); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(r.key); }
              }}
            >
              <title>{label}</title>
            </path>
          );
        })}

        {/* The borders, quiet ones first so an opened region's light edge is
            never cut by its neighbour's. */}
        <g className={`regions-edges${focus ? ' zoomed' : ''}`}>
          {shown.map((r) => <Edge key={r.key} d={areas.regions[r.key]} kind="bed" />)}
          {shown.filter((r) => !r.opened).map((r) => (
            <Edge key={r.key} d={areas.regions[r.key]} kind={pickable.has(r.key) ? 'pickable' : 'quiet'} />
          ))}
          {shown.filter((r) => r.opened).map((r) => (
            <g key={r.key}>
              {!focus && !describe && <Edge d={areas.regions[r.key]} kind="glow wide" />}
              {!focus && !describe && <Edge d={areas.regions[r.key]} kind="glow" />}
              <Edge d={areas.regions[r.key]} kind="opened" />
            </g>
          ))}
        </g>

        {/* Stepped in: the rest of the world sinks into the dark. */}
        {areas && focus && areas.regions[focus] && (
          <path
            d={`M${-WORLD.width} ${-WORLD.height}H${WORLD.width * 2}V${WORLD.height * 2}H${-WORLD.width}Z${areas.regions[focus]}`}
            fillRule="evenodd" className="regions-outside"
          />
        )}

        {isOpening && !skipped && areas?.regions[focus] && (
          <path d={areas.regions[focus]} pathLength="1" className="regions-trace" style={{ strokeWidth: 5 * k }} />
        )}
        {crowned && !focus && shown.some((r) => r.key === crowned.key) && (
          <path
            key={`crown-${crowned.id}`} d={areas.regions[crowned.key]} className="regions-ping crowned"
            style={{ stroke: '#ffe08a' }} vectorEffect="non-scaling-stroke"
          />
        )}
        {ping && shown.some((r) => r.key === ping.key) && (
          <path
            key={ping.id} d={areas.regions[ping.key]} className="regions-ping"
            style={{ stroke: ping.color }} vectorEffect="non-scaling-stroke"
          />
        )}

        {selected && shown.some((r) => r.key === selected) && (
          <path
            d={areas.regions[selected]} fillRule="evenodd"
            className="territory-outline selected" vectorEffect="non-scaling-stroke"
          />
        )}

        <g className={`regions-labels${focus ? ' hidden' : ''}`}>
          {shown.map((r) => {
            const [x, y] = LABEL_AT[r.key];
            const teams = presence.get(r.key) ?? [];
            const sub = describe ? describe(r).sub : subLine(r, finished, split);
            return (
              <g key={r.key} className={`regions-label ${r.status}${pickable.has(r.key) ? ' pickable' : ''}`}>
                <text x={x} y={y} style={{ fontSize: name, strokeWidth: 3.2 * k }}>{SHORT[r.key] ?? r.name}</text>
                {sub && (
                  <text x={x} y={y + name * 1.15} className="sub" style={{ fontSize: name * .86, strokeWidth: 3 * k }}>
                    {sub}
                  </text>
                )}
                {!describe && isFull(r) && (
                  <RegionCrown
                    key={crowned?.key === r.key ? crowned.id : 'worn'} fresh={crowned?.key === r.key}
                    x={x} y={y - name * .95} k={k} size={split ? 26 : 34}
                  />
                )}
                {teams.map((t, i) => (
                  <circle
                    key={t.id}
                    cx={x + (i - (teams.length - 1) / 2) * DOT * 2.6 * k}
                    cy={y + name * (sub ? 1.95 : .85)}
                    r={DOT * k}
                    className="regions-team-dot"
                    style={{ fill: markerColor(t.slot), strokeWidth: 1.4 * k }}
                  >
                    <title>{`${t.name} has opened ${r.name}`}</title>
                  </circle>
                ))}
              </g>
            );
          })}
        </g>
      </svg>
    );
  };

  return (
    <div className="territory-map regions-map">
      <div
        ref={wrapRef}
        className={`territory-map-view regions-map-view${focus ? ' zoomed' : ''}${isOpening ? ' opening' : ''}${skipped ? ' skipped' : ''}`}
        // Opened, the frame is at least the map's shape and as tall as its
        // tasks need. A fixed aspect-ratio is not left to grow by itself:
        // Safari keeps the ratio and cut the tasks off after the first.
        style={focus ? {
          '--tint': REGION_TINT[focus] ?? '#f2c14e',
          minHeight: (size.w * WHOLE.h) / WHOLE.w,
        } : undefined}
        onPointerMove={(e) => {
          if (e.pointerType !== 'mouse') return;
          const key = keyFrom(e);
          if (key !== hovered) setHovered(key);
        }}
        onPointerLeave={() => setHovered(null)}
      >
        {part(vb, home, focus ? undefined : home, 'Region map')}
        {split && !focus && (
          <div className="regions-west">
            <div className="regions-west-map" style={{ width: `${(100 * WEST.w) / EAST.w}%` }}>
              {part(WEST, WEST, WEST, 'Region map, Kourend and Varlamore')}
            </div>
            <div className="regions-aside">
              {aside ?? <OpenedRegions regions={regions} finished={finished} onSelect={still ? null : onSelect} />}
            </div>
          </div>
        )}

        {isOpening && !skipped && (
          <button type="button" className="regions-title" onClick={() => setSkipped(true)}>
            <span>New region</span>
            <strong>{inFocus.name}</strong>
            <span>{inFocus.tiles.length} {inFocus.tiles.length === 1 ? 'task' : 'tasks'} · {pts(inFocus.total ?? 0)}</span>
          </button>
        )}
        {inFocus && (renderZoom
          ? <div key={focus} className="regions-zoom">{renderZoom(inFocus)}</div>
          : <RegionTiles key={focus} region={inFocus} activeTile={activeTile} onTile={onTile} onBack={onBack} />)}
      </div>
      <p className="territory-credit muted">{WORLD.credit}</p>
    </div>
  );
}

const Edge = ({ d, kind }) => <path d={d} className={`regions-edge ${kind}`} vectorEffect="non-scaling-stroke" />;

/** A team's regions and their points, beside the western part on a phone. */
function OpenedRegions({ regions, finished, onSelect }) {
  const mine = regions.filter((r) => r.opened)
    .sort((a, b) => (a.openedAt ?? '').localeCompare(b.openedAt ?? ''));
  const Row = onSelect ? 'button' : 'div';
  return (
    <>
      <h4>{finished ? 'Opened regions' : 'Your regions'}</h4>
      {mine.length === 0 && <p className="muted">None{finished ? '' : ' yet'}.</p>}
      {mine.map((r) => (
        <Row
          key={r.key} className="regions-aside-row"
          {...(onSelect ? { type: 'button', onClick: () => onSelect(r.key) } : {})}
        >
          <span>{SHORT[r.key] ?? r.name}</span>
          {r.total != null && <span className="points">{r.points ?? 0}/{r.total}{r.status === 'open' ? '' : ' ✓'}</span>}
          {r.total != null && mine.length <= BARS_UP_TO && (
            <span className="bar"><i style={{ width: `${Math.min(100, (100 * (r.points ?? 0)) / Math.max(1, r.total))}%` }} /></span>
          )}
        </Row>
      ))}
    </>
  );
}

/**
 * The tasks of the region the map stepped into, as cards over its own
 * landscape. Pressing one opens it in the side panel.
 */
function RegionTiles({ region, activeTile, onTile, onBack }) {
  return (
    <div className="regions-zoom">
      <ZoomHead title={region.name} onBack={onBack}>
        {region.total != null && (
          <>
            <p><strong>{region.points ?? 0}</strong> / {region.total} pts</p>
            <RegionBar region={region} className="regions-zoom-bar" />
          </>
        )}
      </ZoomHead>
      {region.tiles.length === 0 ? (
        <p className="regions-zoom-empty">No tasks in this region.</p>
      ) : (
        <ul className="regions-zoom-tiles">
          {region.tiles.map((t, i) => {
            const s = tileState(t);
            return (
              <li key={t.id} style={{ '--i': i }}>
                <button
                  type="button"
                  className={`regions-zoom-tile ${s}${t.counter && s !== 'done' ? ' counting' : ''}${activeTile === t.id ? ' active' : ''}`}
                  data-tile={t.id}
                  aria-pressed={activeTile === t.id}
                  onClick={() => onTile?.(t.id)}
                >
                  <span className="regions-tile-art">
                    <TileIcon slug={t.icon} fallback={<span>{tileInitial(t.name)}</span>} />
                  </span>
                  <span className="regions-zoom-tile-name">{t.name}</span>
                  <span className="regions-zoom-tile-foot">
                    <span className="regions-tile-worth">{s === 'done' ? '✓ ' : ''}{t.worth} {t.worth === 1 ? 'pt' : 'pts'}</span>
                    {t.counter && s !== 'done'
                      ? <span className="regions-zoom-tile-state">{counterText(t.counter)}</span>
                      : s === 'progress' && <span className="regions-zoom-tile-state">{tileProgressText(t)}</span>}
                  </span>
                  {t.counter && s !== 'done' && (
                    <span className="regions-zoom-tile-count" aria-hidden="true">
                      <span className="xp-bar"><i style={{ width: `${counterShare(t.counter) * 100}%` }} /></span>
                      <b>{Math.floor(counterShare(t.counter) * 100)}%</b>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The heading over a region stepped into: the way out, its name, and a line or two. */
export function ZoomHead({ title, onBack, children }) {
  return (
    <div className="regions-zoom-head">
      <button type="button" className="regions-zoom-back" onClick={onBack}>‹ World map</button>
      <div className="regions-zoom-title">
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

/**
 * The view box, flown towards the region `box` and widened to the frame's own
 * shape, so nothing is cut off whatever the frame's size, or back to `home`,
 * which the frame takes its shape from. A new target mid-flight starts from where the view is, so a
 * quick second press never jumps; reduced motion lands at once.
 */
function useFlight(box, home, size) {
  const aspect = size.w / Math.max(1, size.h);
  const target = useMemo(() => (box ? fitBox(box, aspect, 0.08) : home), [box, home, aspect]);
  const [vb, setVb] = useState(target);
  const current = useRef(target);

  useEffect(() => {
    const from = current.current;
    const still = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (still || sameBox(from, target)) {
      current.current = target;
      setVb(target);
      return undefined;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ZOOM_MS);
      const e = 1 - (1 - t) ** 4; // quick start, long soft landing
      // Width and height move on a log scale, so the zoom feels even rather
      // than rushing the last bit; the centre glides in a straight line.
      const w = from.w * (target.w / from.w) ** e;
      const h = from.h * (target.h / from.h) ** e;
      const cx = from.x + from.w / 2 + (target.x + target.w / 2 - from.x - from.w / 2) * e;
      const cy = from.y + from.h / 2 + (target.y + target.h / 2 - from.y - from.h / 2) * e;
      const next = { x: cx - w / 2, y: cy - h / 2, w, h };
      current.current = next;
      setVb(next);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    // A tab in the background gets no frames: land on time regardless, so
    // the view is right when the player comes back to it.
    const landing = setTimeout(() => {
      cancelAnimationFrame(raf);
      current.current = target;
      setVb(target);
    }, ZOOM_MS + 120);
    return () => { cancelAnimationFrame(raf); clearTimeout(landing); };
  }, [target]);

  return vb;
}

/** `b` with a margin, no smaller than MIN_VIEW, stretched to `aspect`. */
function fitBox(b, aspect, margin) {
  let w = b.w * (1 + margin * 2);
  let h = b.h * (1 + margin * 2);
  if (margin > 0 && Math.max(w, h * aspect) < MIN_VIEW) w = MIN_VIEW;
  if (w / h < aspect) w = h * aspect; else h = w / aspect;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

const sameBox = (a, b) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5
  && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;

/** The small line under a region's name; `short` on a phone, where neighbours' lines would touch. */
function subLine(r, finished, short) {
  if (r.opened || finished) {
    if (r.total == null) return null;
    // Out of all its points, as the bar shows it; the tick says the line
    // (and so a pick) has been reached.
    const mark = r.status === 'complete' || r.status === 'spent' ? ' ✓' : '';
    return short ? `${r.points ?? 0}/${r.total}${mark}` : `${r.points ?? 0} / ${r.total} pts${mark}`;
  }
  return null;
}

/** The same, in words, for a screen reader and the tooltip. */
function statusWords(r, finished) {
  switch (r.status) {
    case 'locked': return finished && r.total != null ? `not opened, ${r.total} points in all` : 'not opened';
    case 'open': return `opened, ${r.points ?? 0} of ${r.total} points${r.need == null ? '' : `, ${r.need} earns a new region`}`;
    case 'complete': return `complete (${r.points} points) — its pick is ready`;
    case 'spent': return `complete (${r.points ?? 0} points), its pick spent`;
    default: return '';
  }
}
