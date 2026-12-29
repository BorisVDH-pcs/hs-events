import { useEffect, useMemo, useRef, useState } from 'react';
import { useCountdown, pad } from '../../lib/countdown.js';
import { canSubmit, timeIsUp } from '../../lib/bingo.js';
import {
  REGIONS, nextStep, pickRefusal, pts, regionByKey, regionStatus, resultText,
} from '../../lib/regions.js';
import { regionWomUrl } from '../../lib/challenge.js';
import useSettleAtEnd from '../../hooks/useSettleAtEnd.js';
import Awards from '../Awards.jsx';
import useXpTiles from '../../hooks/useXpTiles.js';
import { withCounters } from '../../lib/xpTiles.js';
import EventFeed from '../EventFeed.jsx';
import TeamNameEditor from '../TeamNameEditor.jsx';
import StartTimeBadge from '../StartTimeBadge.jsx';
import RegionMap from './RegionMap.jsx';
import RegionMoment, { useMoments } from './RegionMoments.jsx';
import RegionReplay, { podiumRows, useReplay } from './RegionReplay.jsx';
import RegionOverview from './RegionOverview.jsx';
import RegionPanel from './RegionPanel.jsx';
import RegionTilePanel from './RegionTilePanel.jsx';
import RegionStandings from './RegionStandings.jsx';
import TeamGains from './TeamGains.jsx';
import LootBeams from '../fun/LootBeam.jsx';
import FinalHour, { useFinalHour } from '../fun/FinalHour.jsx';
import { LeadBanner, useLead } from '../fun/Lead.jsx';
import PhoneSheet from '../PhoneSheet.jsx';
import { ordinal } from '../../lib/history.js';
import './regions.css';
import { usePlayerView } from '../../lib/playerView.js';

/**
 * The player's view of a Region Bingo: bingo, region by region, on the OSRS
 * world map. docs/region-bingo-rules.md has the rules.
 *
 * The same three columns as the other modes -- standings and feed on the
 * left, the map in the middle, what you pressed on the right -- and one
 * thing at a time on the right: a region, or one of its tasks, never both.
 *
 * Everything that changes the game is the server's: `actions.pick` opens a
 * region, `actions.openTile` opens a task for the uploader, and a tile
 * completes inside add_evidence when the last screenshot lands. This page
 * draws what it is handed (`view`, from lib/regions.js fromServer).
 *
 * THE TIMER works as in BingoGame: submissions are refused from `ends_at`,
 * which fixes the result, and every open page asks the server to record it
 * (`actions.settle`, regions_settle) when its countdown reaches zero.
 *
 * `tileTools` lets a practice game (RegionsPractice) put its "Finish this task"
 * button under the tile panel, and `side` its controls under it in the right
 * column. A real game passes neither.
 */
export default function RegionsGame({
  game, teams, myTeamId, myRole, view: board, standings, events, evidence, actions, onRefresh, tileTools, side = null,
}) {
  const page = usePlayerView();
  const [tab, setTab] = useState('map');
  const showBoard = () => { setTab('map'); page.showBoard(); };
  const { xp, updateTeam } = useXpTiles(
    game.id, Boolean(myTeamId) && ['active', 'finished'].includes(game.status), game.status === 'active', events?.[0]?.id ?? null,
  );
  const view = useMemo(() => withCounters(board, xp), [board, xp]);
  const [selected, setSelected] = useState(null);
  const [tileId, setTileId] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  const isPreparation = game.status === 'setup' || game.status === 'placement';
  const isActive = game.status === 'active';
  const finished = game.status === 'finished';
  const myTeam = teams.find((t) => t.id === myTeamId) ?? null;
  const myRow = standings.find((s) => s.team_id === myTeamId);

  // The dots: which teams opened each region, once the game is over. While it
  // runs the server names only my own, and those are the bright ones already.
  const presence = useMemo(() => {
    const out = new Map(REGIONS.map((r) => [r.key, []]));
    if (!finished) return out;
    for (const s of standings) {
      for (const key of s.regions_open ?? []) out.get(key)?.push({ id: s.team_id, name: s.team_name, slot: s.slot });
    }
    return out;
  }, [standings, finished]);

  const pickable = useMemo(() => new Set(
    REGIONS.map((r) => r.key).filter((key) => regionStatus(view.regions.get(key)) === 'locked'
      && pickRefusal({ game, view, regionKey: key, myTeamId, now }) === null),
  ), [game, view, myTeamId, now]);

  useSettleAtEnd({
    active: isActive, gameId: game.id, endsAt: game.ends_at, now, setNow,
    settle: actions?.settle, onRefresh,
  });

  // The celebrations. What I did myself takes the stage; what a teammate did
  // is a slip at the top, so nobody is pulled off what they were doing.
  const [opening, setOpening] = useState(null);
  const myPick = useRef(null);
  const dress = (m) => {
    if (m.kind === 'open') {
      if (myPick.current !== m.region.key) return m;
      myPick.current = null;
      setOpening(m.region.key);
      return null;
    }
    if (m.kind === 'crown') return { ...m, onMap: !tileId || view.tiles.find((t) => t.id === tileId)?.region === m.region.key };
    const mine = tileId === m.tile.id;
    // A region earned is for the whole team, unless this player has a task open.
    return { ...m, big: mine || (m.line && !tileId), byTeam: !mine };
  };
  const [moment, nextMoment] = useMoments({
    view, scope: `${game.id}:${myTeamId}`, live: isActive && Boolean(myTeamId), dress,
  });
  const pick = async (key) => {
    myPick.current = key;
    try { return await actions.pick(key); } catch (e) { myPick.current = null; throw e; }
  };
  // A region done to its last task: out to the world map, where its crown
  // falls. Not for a player who is on a task elsewhere; they get the slip.
  const [crowned, setCrowned] = useState(null);
  const crown = (m) => {
    setTileId(null);
    setSelected(null);
    setCrowned({ key: m.region.key, id: m.id });
    showBoard();
    requestAnimationFrame(() => document.getElementById('regions-map-section')?.scrollIntoView({ block: 'nearest' }));
  };
  useEffect(() => { if (moment?.kind === 'crown' && moment.onMap) crown(moment); }, [moment?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const look = (m) => {
    if (m.kind === 'crown') { crown(m); return; }
    if (m.kind === 'task' && !m.line) { setSelected(m.region.key); setTileId(m.tile.id); showBoard(); return; }
    setTileId(null);
    if (m.kind === 'open') { setSelected(m.region.key); setOpening(m.region.key); } else setSelected(null);
    showBoard();
  };
  // The show is for the first step into the region; the next one is as always.
  useEffect(() => { if (opening && selected !== opening) setOpening(null); }, [opening, selected]);

  const scope = `${game.id}:${myTeamId}`;
  const [lead, leadDone] = useLead({ standings, myTeamId, scope, live: isActive, score: (s) => s.points });
  const finalHour = useFinalHour(game.ends_at, isActive);
  const replay = useReplay({ game, refreshKey: events?.[0]?.id ?? null });

  const select = (key) => {
    setTab('map');
    setTileId(null);
    setSelected((s) => (s === key ? null : key));
  };
  const region = selected ? view.regions.get(selected) : null;
  const tile = tileId ? view.tiles.find((t) => t.id === tileId) ?? null : null;
  // A region whose tasks the team can see is stepped into: the map flies in
  // and lays them out. One it has not opened stays on the world map, where
  // the side panel offers the pick -- and flies in the moment it is opened.
  const focus = region && !isPreparation && (region.opened || finished) ? region.key : null;
  const leave = () => { setTileId(null); setSelected(null); };

  // Esc steps back: out of a task, then out of the region.
  useEffect(() => {
    if (!focus) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (e.target.closest?.('input, textarea, select, [role="dialog"], [role="alertdialog"], dialog')) return;
      if (tileId) setTileId(null); else setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focus, tileId]);

  const map = (
    <RegionMap
      view={view} pickable={isActive ? pickable : new Set()} presence={presence}
      selected={selected} onSelect={select} finished={finished}
      focus={focus} activeTile={tileId} onTile={setTileId} onBack={leave}
      opening={opening} crowned={crowned}
    />
  );

  if (isPreparation) {
    const free = regionByKey.get(game.region_passive)?.name;
    return (
      <>
        {myTeamId && <StartTimeBadge startsAt={game.starts_at} mode={game.mode} />}
        {myRole === 'captain' && myTeam && (
          <section className="card">
            <h2>Your team</h2>
            <TeamNameEditor team={myTeam} onRenamed={() => onRefresh?.()} />
          </section>
        )}
        <section className="card">
          <h2>{game.name}</h2>
          <p className="muted">
            Score points in a region to open the next one. {myRole === 'captain' ? 'You pick' : 'Your captain picks'} the
            first when the game starts. {free && `${free} is open to every team from the start. `}Most points wins.
          </p>
        </section>
        <section className="boards" id="regions-map-section">{map}</section>
        <EventFeed events={events} teams={teams} myTeamId={myTeamId} />
      </>
    );
  }

  const onMap = tab === 'map' || !view.gains;
  const result = resultText(game, teams, standings);
  const step = nextStep(view, game, myTeamId);
  const submittable = canSubmit(game, myTeamId, now);
  const closedReason = !isActive
    ? 'The game is over.'
    : timeIsUp(game, now) ? 'Time is up — no more submissions.' : null;
  const opened = [...view.regions.values()].filter((r) => r.opened)
    .sort((a, b) => (a.openedAt ?? '').localeCompare(b.openedAt ?? ''));

  return (
    <>
      {moment && <RegionMoment key={moment.id} moment={moment} onDone={nextMoment} onLook={look} />}
      {lead && !moment && <LeadBanner name={lead} onDone={leadDone} />}
      <LootBeams tiles={view.tiles} scope={scope} live={isActive && Boolean(myTeamId)} />
      <FinalHour on={finalHour} endsAt={game.ends_at} />
      {/* The banner names the winner, so it waits for the replay to get there. */}
      {result && !replay.holding && <p className="banner">{result}</p>}
      {replay.frames.length > 0 && (
        <RegionReplay key={game.id} replay={replay} teams={teams} standings={standings} passive={game.region_passive} myTeamId={myTeamId} winner={teams.find((t) => t.id === game.winner_team_id)} />
      )}
      {finished && !replay.holding && (
        <Awards
          game={game} refreshKey={events?.[0]?.id} winner={teams.find((t) => t.id === game.winner_team_id)?.name}
          podium={podiumRows(standings, myTeamId)}
        />
      )}

      <section className={`boards${finalHour ? ' final-hour' : ''}`}>
        <div className="board-layout territory-layout regions-layout">
          <div className={`feed-col${replay.holding ? ' held' : ''}`}>
            <div id="regions-standings-section">
              <RegionStandings rows={standings} myTeamId={myTeamId} onFind={(key) => { select(key); showBoard(); }} />
              {view.wom && (
                <a className="regions-wom" href={regionWomUrl(view.wom)} target="_blank" rel="noreferrer noopener">
                  <span><b>Boss kills and XP</b><span className="muted">Every team, on Wise Old Man</span></span>
                  <span aria-hidden="true">↗</span>
                </a>
              )}
            </div>
            <EventFeed events={events} teams={teams} myTeamId={myTeamId} />
          </div>

          <div className="board-col" id="regions-map-section">
            <div className="tabs board-tabs territory-tabs">
              <button className={onMap ? 'on' : ''} aria-current={onMap ? 'true' : undefined} onClick={() => setTab('map')}>
                World map{myTeam ? ` · ${myRow?.points ?? 0} pts` : ''}
                {myRow?.points > 0 && <span className="narrow-only"> · {ordinal(myRow.place)}</span>}
              </button>
              {view.gains && (
                <button className={onMap ? '' : 'on'} aria-current={onMap ? undefined : 'true'} onClick={() => setTab('gains')}>
                  XP and EHB
                </button>
              )}
              {isActive && <RegionsTimer endsAt={game.ends_at} />}
            </div>
            {!onMap && <TeamGains gains={view.gains} teams={teams} myTeamId={myTeamId} wom={view.wom} finished={finished} />}
            {onMap && step && (
              <p className={`regions-next${pickable.size ? ' lit' : ''}`} role="status">{step}</p>
            )}
            {onMap && map}
            {onMap && !focus && <RegionsLegend pickable={isActive && pickable.size > 0} dots={finished} />}
          </div>

          <div className="side-col" id="regions-side-section">
            {/* A region stepped into is on the map itself, with its tasks; only a
                task, or a region the team could open, needs the sheet. */}
            <PhoneSheet
              open={Boolean(tile || (region && !focus))}
              label={tile ? 'Task' : 'Region'}
              onClose={() => (tile ? setTileId(null) : setSelected(null))}
            >
              {tile && region ? (
                <>
                  <RegionTilePanel
                    key={tile.id}
                    tile={tile}
                    regionName={region.name}
                    gameId={game.id}
                    teamId={myTeamId}
                    submittable={submittable && region.opened}
                    closedReason={closedReason}
                    evidence={evidence}
                    onOpen={actions.openTile}
                    onRefresh={onRefresh}
                    onBack={() => setTileId(null)}
                    me={xp?.me}
                    regionTiles={region.tiles}
                    reading={xp?.team}
                    onUpdateTeam={submittable && region.opened ? async () => { const n = await updateTeam(); onRefresh?.(); return n; } : null}
                  />
                  {tileTools?.(tile)}
                </>
              ) : region ? (
                <RegionPanel
                  key={region.key}
                  game={game}
                  view={view}
                  region={region}
                  presence={presence.get(region.key) ?? []}
                  myTeamId={myTeamId}
                  finished={finished}
                  onPick={pick}
                  onRefresh={onRefresh}
                  onClose={() => setSelected(null)}
                />
              ) : (
                <RegionOverview
                  regions={opened} threshold={view.threshold} finished={finished} onSelect={select}
                />
              )}
            </PhoneSheet>
            {side}
          </div>
        </div>
      </section>
    </>
  );
}

/** "Ends in 1d 04:12:09", or nothing when the game has no timer. */
function RegionsTimer({ endsAt }) {
  const left = useCountdown(endsAt);
  if (!left.set) return null;
  return (
    <span className="next-move-tab bingo-timer" role="timer">
      {left.started
        ? "Time's up"
        : `Ends in ${left.days > 0 ? `${left.days}d ` : ''}${pad(left.hours)}:${pad(left.minutes)}:${pad(left.seconds)}`}
    </span>
  );
}

function RegionsLegend({ pickable, dots }) {
  return (
    <ul className="territory-legend regions-legend muted" aria-label="Map key">
      <li><span className="key regions-key open" /> Opened</li>
      {pickable && <li><span className="key regions-key pickable" /> You can open it</li>}
      <li><span className="key regions-key locked" /> Not opened</li>
      <li>✓ Enough points for a new region</li>
      {dots && <li><span className="regions-dot-key" style={{ background: 'var(--gold)' }} /> A team that opened it</li>}
    </ul>
  );
}
