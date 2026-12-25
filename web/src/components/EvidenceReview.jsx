import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  supabase, adminCheckEvidence, adminRevokeEvidence, evidenceChecks, evidenceSources, samePictures,
} from '../lib/supabase.js';
import { signedUrls } from '../lib/evidence.js';
import { evidenceSource, withSources } from '../lib/evidenceSource.js';
import { livePollMs } from '../lib/liveWatch.js';
import { samePictureText, withSamePictures } from '../lib/samePictures.js';
import { coordLabel, fromPosition } from '../lib/board.js';
import { millionsLabel } from '../lib/millions.js';
import { placeAtPosition } from '../lib/territory.js';
import { regionAt, regionByKey } from '../lib/regions.js';
import { useConfirm } from './ConfirmDialog.jsx';

/**
 * The organiser's read of every piece of evidence in a game.
 *
 * There is no approve or reject here on purpose: uploading is what unlocks the
 * shot, and the game does not stop to wait on a queue mid-event. This exists so
 * that a disputed tile can be settled by looking, and so a team that is inventing
 * completions can be caught. Nothing on this screen is destructive.
 *
 * It names the tile and the team side by side, which is exactly what a player
 * must never see across the line — admin_list_evidence() refuses anyone who is
 * not an admin, so this is gated at the database, not by hiding the component.
 *
 * A row a RuneLite plugin handed in (Dink, through the intake function) says
 * "Sent by plugin", with what the plugin reported under it. That comes from
 * admin_evidence_sources(), behind the same gate, and is laid on by id; a row
 * it does not name is an upload from the site, which stays the normal way in.
 *
 * ---- why it pages, and why it signs a page at a time ----
 *
 * The bucket is private, so every image needs a signed URL, and those expire
 * after an hour. This screen used to mint one for every row in the game the
 * moment it mounted and never mint another — which fails twice over. A game's
 * worth of screenshots is several hundred full-size images rendered at once,
 * and an organiser who leaves the tab open through an event (which is what
 * this tab is for) comes back after the hour to a screen of broken images and
 * no reason given. EvidencePanel had this right for one tile and said so in a
 * comment; this is the same lesson applied to the list.
 *
 * So: the rows are fetched once — the metadata is small and it is what the
 * filters are built from — and only the page on screen is ever signed. Coming
 * back to a stale tab re-signs it.
 *
 * The filters are the other half of the same problem. The screen exists to
 * settle a dispute, and a dispute is about one tile; scrolling a whole event
 * to find it is not reading, it is searching by eye.
 *
 * ---- the one destructive thing on it ----
 *
 * Revoke (20260918163924) is the exception to "nothing on this screen is
 * destructive", and it is here because this is the screen where the mistake is
 * found: the row shows the screenshot next to the drop it was filed as, which
 * is what a mis-pick actually looks like — the right picture against the wrong
 * name.
 *
 * Every press previews first. `admin_revoke_evidence` refuses nothing, so the
 * dialog is the only thing between an organiser and a withdrawn shot, a
 * refloated ship or a reopened game; the preview is that same function run
 * against the real rows and rolled back, so the list it prints is what will
 * happen rather than a second guess at it.
 */

/**
 * Groups per page -- one team's work on one tile each. Enough to scan, few
 * enough to sign and paint at once: a closed group signs only its strip.
 */
const PAGE = 15;

/** Thumbnails on a closed group's strip. */
const STRIP = 4;

/**
 * When a page's URLs are old enough to be worth replacing.
 *
 * Under the hour they are minted for, with room to spare: the check runs when
 * the tab is looked at, so it has to be comfortably early rather than exactly
 * right — a URL that expires two minutes after the check passes is still a
 * broken image.
 */
const RESIGN_AFTER_MS = 45 * 60 * 1000;

/**
 * What a submission was filed as — the half of the row that a mis-pick is
 * actually visible in.
 *
 * A `value` tile's `points` is tenths of a million (20260913040000), so it
 * goes through millionsLabel like every other screen. A set tile's is always
 * 1 and saying so is noise: what matters there is which piece it was. A tile
 * with no drop list at all has nothing to name, and returns null rather than
 * an empty badge.
 */
function submissionLabel(r) {
  if (r.completion === 'value') return `${millionsLabel(r.points)}m`;
  if (!r.option_label) return null;
  if (r.completion === 'one_set' || r.completion === 'each_set') return r.option_label;
  return `${r.option_label} · ${r.points} pt${r.points === 1 ? '' : 's'}`;
}

/**
 * The preview, as sentences.
 *
 * Every line comes from a field `admin_revoke_evidence` filled in while doing
 * the real work, so this narrates the rollback rather than predicting it. The
 * order is deliberate: what happens to the shot, then to the board, then to
 * the match, then the one thing that is merely untidy.
 */
function consequences(p) {
  const out = [];

  // Bingo has no shot, ship or slot -- only whether the tile still counts, and
  // what that does to the result.
  if (p.mode === 'snakes') {
    // Snakes and Ladders: the tile stops counting, and nobody moves.
    if (p.uncompleted) {
      out.push(`Tile ${p.position} no longer counts as done for ${p.team_name}. Their marker does not move — `
        + 'if they are standing on it, they must finish it again before they can roll.');
    } else if (p.was_completed) {
      out.push('The tile stays done — it still meets its target without this piece, or an organiser completed it.');
    }
    if (p.game_reopened) out.push(`The game is reopened — ${p.team_name} no longer has tile 100 done.`);
    if (p.winner_changed) out.push('The winner changes to whoever is now furthest along.');
    out.push('Other teams are told nothing, though the standings show the lower count.');
  } else if (p.mode === 'territory') {
    // Territory: a place that stops counting changes hands back.
    const place = placeAtPosition(p.position)?.name ?? 'The place';
    if (p.uncompleted) {
      out.push(`${p.team_name} loses ${place}. It goes back to whoever held it before, or becomes free land. `
        + `To take it again, ${p.team_name} opens it again (one of their 2 places) and finishes the task.`);
    } else if (p.was_completed) {
      out.push(`${place} stays taken — the task is still met without this piece.`);
    }
    if (p.winner_changed) out.push('The winner changes to whoever now has the highest score.');
    out.push('Everyone sees the map change, but not why.');
  } else if (p.mode === 'regions') {
    // Region Bingo: the tile's points come off. Whether that drops the region
    // below the line is not in the preview, so it is said as what would follow.
    const region = squareLabel(p.position, p.mode);
    if (p.uncompleted) {
      out.push(`The tile is no longer complete — ${p.team_name} loses its points and can submit against it again.`);
      out.push(`If that takes ${p.team_name} below the line in ${region}, the region is no longer complete: `
        + 'a pick it earned and they have not spent yet is taken back. A region they already opened with it '
        + 'stays open.');
    } else if (p.was_completed) {
      out.push('The tile still meets its target without this piece, so it stays completed and keeps its points.');
    }
    if (p.winner_changed) out.push('The game is over, so the winner is checked again — it changes to whoever now has the most points.');
    out.push('Other teams are told nothing, though the standings show the lower score.');
  } else if (p.mode === 'bingo') {
    if (p.uncompleted) {
      out.push(`The tile is no longer complete — it stops counting for ${p.team_name}, who can submit against it again.`);
    } else if (p.was_completed) {
      out.push('The tile still meets its target without this piece, so it stays completed.');
    }
    if (p.game_reopened) out.push(`The game is reopened — ${p.team_name} no longer has a full card.`);
    if (p.winner_changed) out.push('The winner changes to whoever now leads the standings.');
    out.push('Other teams are told nothing, though the standings show the lower count.');
  } else if (p.unfired) {
    out.push(p.shot_result === 'hit'
      ? 'The shot is withdrawn — that HIT stops counting.'
      : 'The shot is withdrawn — that miss stops counting.');
    // Not "goes back to active". It is unlocked: the tile and every other
    // screenshot on it survive, but it holds no slot and takes no evidence
    // until the team locks it in again — which is what keeps a revoke from
    // handing them a fourth active tile.
    out.push(p.parked
      ? `The tile is unlocked, keeping its progress. ${p.team_name} must lock it in again — costing a slot — before they can submit against it.`
      : 'The tile goes back to active, so the team can submit against it again.');
  } else if (p.was_fired) {
    out.push('The tile still meets its target without this piece, so the shot stands and the board does not move.');
  }

  if (p.ship_refloated) out.push(`A ${p.ship_size}-tile ship is no longer sunk.`);
  if (p.reveals_withdrawn > 0) {
    out.push(p.reveals_withdrawn === 1
      ? 'The free square revealed around that ship is taken back.'
      : `The ${p.reveals_withdrawn} free squares revealed around that ship are taken back.`);
  }
  if (p.game_reopened) out.push(`The game is reopened — ${p.team_name} loses the win.`);

  // Who sees what, said out loud. The organiser is deciding whether to press
  // this in the middle of a live event, and "does the other team find out"
  // is the question they will actually have — worth answering in the dialog
  // rather than leaving them to reason about RLS policies.
  if (p.mode !== 'bingo' && p.mode !== 'snakes' && p.mode !== 'territory' && p.mode !== 'regions') {
    out.push(p.announced_to_all
      ? `The other team is told a shot was withdrawn — not which square, which tile, or what was on it.`
      : `The other team is told nothing.`);
  }
  if (p.over_slot_limit) {
    out.push(`${p.team_name} will be holding ${p.active_tiles} tiles, over the limit of ${p.max_active_tiles}.`);
  }

  // Said in the unit the tile is actually scored in. "0 pieces of evidence" is
  // true of a points tile and tells the organiser nothing about how far off it
  // now is; `points_per_set` is left out because its target is per group, so a
  // single "of N" would be a lie.
  if (p.completion === 'value') {
    out.push(`${p.team_name} is left with ${millionsLabel(p.points_left)}m of the ${millionsLabel(p.required_evidence)}m this tile needs.`);
  } else if (p.completion === 'points') {
    out.push(`${p.team_name} is left with ${p.points_left} of the ${p.required_evidence} points this tile needs.`);
  } else {
    out.push(`${p.team_name} is left with ${p.evidence_left} piece${p.evidence_left === 1 ? '' : 's'} of evidence on this tile.`);
  }

  return out;
}

/**
 * How a square is named: a coordinate on a lettered grid, a number in Snakes
 * and Ladders, where tiles run 1-100 and nobody says "B2" for tile 12.
 */
function squareLabel(position, mode) {
  if (mode === 'snakes') return `Tile ${position}`;
  // Territory: a task belongs to a place, and players know it by its name.
  if (mode === 'territory') return placeAtPosition(position)?.name ?? `Square ${position}`;
  // Region Bingo: the region, which is what players and the feed call it.
  if (mode === 'regions') return regionByKey.get(regionAt(position))?.name ?? `Square ${position}`;
  const { row, col } = fromPosition(position);
  return coordLabel(row, col);
}

/**
 * A pet traded for a rollback (snakes, 20261005130000), shaped like an
 * evidence row so it groups and signs with the rest. It is not tile evidence
 * -- it never counted towards the tile -- so it has no status and no Revoke:
 * the rollback it bought is taken back on the race table instead.
 */
function petRow(p) {
  return {
    id: `pet-${p.id}`,
    pet: true,
    claim_id: p.claim_id,
    storage_path: p.storage_path,
    public_url: p.public_url,
    uploaded_by_name: p.traded_by_name ?? 'unknown',
    created_at: p.created_at,
    team_id: p.team_id,
    team_name: p.team_name,
    tile_position: p.tile_position,
    tile_name: p.tile_name,
    status: null,
  };
}

const newestFirst = (a, b) => new Date(b.created_at) - new Date(a.created_at);

function statusText(status) {
  if (status === 'fired') return ' · fired';
  if (status === 'completed') return ' · completed';
  if (status === 'active') return ' · not yet finished';
  return '';
}

export default function EvidenceReview({ gameId, mode }) {
  const [rows, setRows] = useState([]);
  const [urls, setUrls] = useState({});
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const [team, setTeam] = useState('');
  const [player, setPlayer] = useState('');
  const [query, setQuery] = useState('');
  // Only screenshots whose file was handed in more than once.
  const [sameOnly, setSameOnly] = useState(false);
  // Which rows a host has looked at: { row id: { by, at } }. Null while the
  // database cannot say, and then nothing on the screen speaks of it.
  const [checks, setChecks] = useState(null);
  const [todoOnly, setTodoOnly] = useState(false);
  const [page, setPage] = useState(0);
  // Which team-and-tile groups are open, by key.
  const [open, setOpen] = useState(() => new Set());

  // Bumped after a successful revoke, to refetch the list. The row is gone and
  // the claim beside it may have changed status, so nothing local can be
  // patched up honestly — the list is small and comes back in one call.
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(null);
  const [confirm, confirmDialog] = useConfirm();

  // Kept apart from `error`, which is a failure to LOAD and replaces the
  // screen. A revoke that is refused must not take the list with it — the
  // organiser is mid-dispute and still needs to see the evidence.
  const [actionError, setActionError] = useState(null);
  // Set when the database could not say which evidence a plugin sent. The
  // rows still load; they just cannot be told apart, and the screen says so
  // rather than pass plugin evidence off as uploads.
  const [sourceNote, setSourceNote] = useState(null);

  const mintedAt = useRef(0);
  // Bumped per signing run, so a slow reply for a page already left cannot
  // paint its URLs over the page now on screen.
  const signSeq = useRef(0);

  useEffect(() => {
    if (!gameId) { setRows([]); return undefined; }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      supabase.rpc('admin_list_evidence', { p_game_id: gameId }),
      mode === 'snakes'
        ? supabase.rpc('admin_list_pet_trades', { p_game_id: gameId })
        : Promise.resolve({ data: [] }),
      // Which rows a plugin sent. Null (no label anywhere) until the database
      // has the plugin's functions; an error is caught here so that it costs
      // the labels, not the screen.
      evidenceSources(gameId).catch((e) => ({ failed: e.message })),
      // Which rows share one file. A failure costs the marks, nothing else.
      samePictures(gameId).catch(() => null),
    ])
      .then(([ev, pets, sources, same]) => {
        if (cancelled) return;
        if (ev.error) { setError(ev.error.message); return; }
        // A pet list that fails to load costs the pets, not the screen.
        const petRows = pets.error ? [] : (pets.data ?? []).map(petRow);
        const failed = sources?.failed;
        setSourceNote(failed ? `Could not tell which evidence a plugin sent: ${failed}` : null);
        const listed = withSources([...(ev.data ?? []), ...petRows], failed ? null : sources);
        setRows(withSamePictures(listed, same).sort(newestFirst));
        setError(null);
      })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [gameId, mode, tick]);

  // Asked again now and then: the point of the mark is what the OTHER host has
  // already looked at. A failed read keeps what was there.
  const loadChecks = useCallback(async () => {
    if (!gameId) return;
    try {
      const list = await evidenceChecks(gameId);
      setChecks(list && Object.fromEntries(list.map((c) => [c.row_id, { by: c.checked_by_name, at: c.checked_at }])));
    } catch { /* the next look */ }
  }, [gameId]);
  useEffect(() => {
    setChecks(null);
    loadChecks();
    const timer = setInterval(() => { if (!document.hidden) loadChecks(); }, livePollMs());
    return () => clearInterval(timer);
  }, [loadChecks]);

  const check = useCallback(async (ids, on) => {
    try {
      await adminCheckEvidence(gameId, ids, on);
      setActionError(null);
    } catch (e) {
      setActionError(e.message);
    }
    await loadChecks();
  }, [gameId, loadChecks]);

  const teams = useMemo(
    () => [...new Set(rows.map((r) => r.team_name).filter(Boolean))].sort(),
    [rows]
  );
  const players = useMemo(
    () => [...new Set(rows.map((r) => r.uploaded_by_name).filter(Boolean))].sort(),
    [rows]
  );

  const sameCount = useMemo(() => rows.filter((r) => r.same).length, [rows]);
  // Revoking the last one takes the filter's button away; let go of it too.
  const onlySame = sameOnly && sameCount > 0;

  const todoCount = useMemo(() => (checks ? rows.filter((r) => !checks[r.id]).length : 0), [rows, checks]);
  const onlyTodo = todoOnly && checks !== null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (team && r.team_name !== team) return false;
      if (player && r.uploaded_by_name !== player) return false;
      if (onlySame && !r.same) return false;
      if (onlyTodo && checks[r.id]) return false;
      if (!q) return true;
      // The coordinate is searched as well as the name, because a dispute
      // arrives as "what did they send for H7", not as a tile's wording.
      return `${r.tile_name ?? ''} ${squareLabel(r.tile_position, mode)}`.toLowerCase().includes(q);
    });
  }, [rows, team, player, query, mode, onlySame, onlyTodo, checks]);

  /**
   * One group per team per tile, newest activity first. A tile that needs ten
   * screenshots used to be ten rows, and a dispute is about the tile, so the
   * list was several times longer than the number of things to look at. A
   * group opens into its screenshots, each with its own Revoke as before.
   */
  const groups = useMemo(() => {
    const byKey = new Map();
    for (const r of filtered) {
      const key = r.claim_id ?? `${r.team_id}:${r.tile_position}`;
      let g = byKey.get(key);
      if (!g) {
        g = {
          key, team_name: r.team_name, tile_name: r.tile_name, tile_position: r.tile_position,
          status: null, items: [], pets: 0,
        };
        byKey.set(key, g);
      }
      g.items.push(r);
      if (r.pet) g.pets += 1;
      else if (r.status) g.status = r.status;
    }
    // `filtered` is newest first already, so each group's first item is its
    // latest, and the groups come out in the order of their latest.
    return [...byKey.values()];
  }, [filtered]);

  // A filter narrowing the list under a page you had scrolled to would leave
  // you on an empty page 4 of 1.
  useEffect(() => { setPage(0); }, [team, player, query, onlySame, onlyTodo]);

  const pageCount = Math.max(1, Math.ceil(groups.length / PAGE));
  const shown = groups.slice(page * PAGE, page * PAGE + PAGE);
  // One group left after filtering is the one being looked for: open it.
  const isOpen = (g) => groups.length === 1 || open.has(g.key);
  const toggle = (key) => setOpen((s) => {
    const next = new Set(s);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  // The identity of what is on screen -- a closed group's strip, an open
  // group's every screenshot -- as a plain string so the effect below re-runs
  // on a genuine change rather than on every render.
  const pageKey = shown
    .flatMap((g) => (isOpen(g) ? g.items : g.items.slice(0, STRIP)))
    .map((r) => r.storage_path)
    .join('\n');

  const sign = useCallback(async (paths) => {
    if (!paths.length) { setUrls({}); return; }
    const seq = ++signSeq.current;
    try {
      const map = await signedUrls(paths);
      if (seq !== signSeq.current) return;
      setUrls(map);
      mintedAt.current = Date.now();
      setError(null);
    } catch (e) {
      if (seq === signSeq.current) setError(e.message);
    }
  }, []);

  useEffect(() => {
    sign(pageKey ? pageKey.split('\n') : []);
  }, [pageKey, sign]);

  // Coming back to a tab that has been open past the expiry. Same pair of
  // listeners the board uses, and for the same reason: only visibilitychange
  // covers a phone unlocking, only focus covers a desktop alt-tab.
  useEffect(() => {
    if (!pageKey) return undefined;
    const recheck = () => {
      if (document.hidden) return;
      if (Date.now() - mintedAt.current < RESIGN_AFTER_MS) return;
      sign(pageKey.split('\n'));
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [pageKey, sign]);

  /**
   * Preview, ask, then do it.
   *
   * Two calls to the same RPC. The first is the dry run, and its answer is the
   * dialog; the second is the same function without the rollback. They are not
   * one transaction, so in principle the tile could move between them — a team
   * member landing a screenshot in the half-second the dialog is open. That is
   * survivable rather than guarded: the second call re-reads everything and
   * takes the claim's row lock, so it acts on the state it finds rather than
   * the state that was described, and the worst case is a dialog that
   * overstated what happened. Locking the claim for the length of a human
   * decision is the alternative, and it would block the team mid-event.
   */
  const revoke = useCallback(async (r) => {
    setBusy(r.id);
    try {
      const p = await adminRevokeEvidence(r.id, true);
      const filed = submissionLabel(r);

      const ok = await confirm(
        <>
          <strong>{r.tile_name}</strong> {squareLabel(r.tile_position, mode)} — {r.team_name},
          {' '}submitted by {r.uploaded_by_name}
          {filed ? <> and filed as <strong>{filed}</strong></> : null}.
          {consequences(p).map((line) => (
            <span key={line}><br />{line}</span>
          ))}
        </>,
        {
          title: 'Revoke this submission?',
          confirmLabel: 'Revoke it',
          danger: true,
        },
      );
      if (!ok) return;

      await adminRevokeEvidence(r.id, false);
      setTick((t) => t + 1);
      setActionError(null);
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(null);
    }
  }, [confirm, mode]);

  if (error) return <p className="error">{error}</p>;
  if (loading) return <p className="muted">Loading evidence…</p>;
  if (!rows.length) return <p className="muted">No evidence submitted yet.</p>;

  const filtering = Boolean(team || player || query.trim() || onlySame || onlyTodo);
  const groupWord = `${groups.length} team tile${groups.length === 1 ? '' : 's'}`;

  const thumb = (r, alt) => (urls[r.storage_path]
    ? <img src={urls[r.storage_path]} alt={alt} loading="lazy" />
    : <span className="evidence-pending" />);

  // "Checked": a note for the other hosts, and nothing the game looks at.
  const checkButton = (r) => {
    if (!checks) return null;
    const done = checks[r.id];
    return (
      <button
        type="button"
        className="ghost evidence-check"
        aria-pressed={Boolean(done)}
        title={done ? `Checked by ${done.by ?? 'a former host'}, ${new Date(done.at).toLocaleString()}` : undefined}
        aria-label={`Checked: ${r.uploaded_by_name}'s submission for ${r.tile_name}`}
        onClick={() => check([r.id], !done)}
      >
        {done ? `✓ ${done.by ?? 'Checked'}` : 'Mark checked'}
      </button>
    );
  };

  const sameTag = (r) => {
    const s = samePictureText(r, (o) => squareLabel(o.tile_position, mode));
    return s && <span className="evidence-same" title={s.title}>{s.label}</span>;
  };

  const item = (r) => {
    if (r.pet) {
      return (
        <li key={r.id} className="evidence-pet">
          <a href={urls[r.storage_path]} target="_blank" rel="noreferrer">
            {thumb(r, `Pet traded by ${r.uploaded_by_name} on ${r.tile_name}`)}
          </a>
          <div className="meta">
            <span className="evidence-filed">🐾 Pet traded for a rollback</span>
            {sameTag(r)}
            <span className="muted">{r.uploaded_by_name} · {new Date(r.created_at).toLocaleString()}</span>
            <span className="muted">
              Never counts towards the tile. To undo it, take the rollback back on the race table.
            </span>
          </div>
          {checkButton(r)}
        </li>
      );
    }
    const filed = submissionLabel(r);
    // How it arrived, when it was not an upload on the site. "Sent by plugin"
    // and never "verified": see lib/evidenceSource.js.
    const sent = evidenceSource(r);
    return (
      <li key={r.id}>
        <a href={urls[r.storage_path]} target="_blank" rel="noreferrer">
          {thumb(r, `Submitted by ${r.uploaded_by_name} for ${r.tile_name}`)}
        </a>
        <div className="meta">
          {/* The drop it was filed as, beside the picture of the drop it
              actually shows. A mis-pick is only visible as the two
              disagreeing, so this is the whole reason the screen can settle
              one. */}
          {(filed || sent || r.same) && (
            <div className="evidence-tags">
              {filed && <span className="evidence-filed">{filed}</span>}
              {sent && <span className="evidence-sent" title={sent.title}>{sent.label}</span>}
              {sameTag(r)}
            </div>
          )}
          {/* What the plugin said dropped: the one line that says what a
              picture is for when the drop is not in it. */}
          {sent?.drop && <span className="evidence-sent-drop">{sent.drop}</span>}
          <span className="muted">
            {r.uploaded_by_name} · {new Date(r.created_at).toLocaleString()}
          </span>
          {sent?.lines.map((line) => <span key={line} className="muted evidence-sent-detail">{line}</span>)}
        </div>
        {checkButton(r)}
        <button
          className="ghost danger evidence-revoke"
          disabled={busy !== null}
          onClick={() => revoke(r)}
          aria-label={`Revoke ${r.uploaded_by_name}'s submission for ${r.tile_name}`}
        >
          {busy === r.id ? 'Checking…' : 'Revoke'}
        </button>
      </li>
    );
  };

  return (
    <>
      {confirmDialog}
      {actionError && <p className="error">{actionError}</p>}
      {sourceNote && <p className="muted">{sourceNote}</p>}

      <div className="evidence-filters">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={mode === 'snakes' ? 'Tile name or number' : mode === 'territory' ? 'Task or place'
            : mode === 'regions' ? 'Tile name or region' : 'Tile name or square'}
          aria-label="Filter by tile"
        />
        <select value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Filter by team">
          <option value="">{teams.length === 2 ? 'Both teams' : 'All teams'}</option>
          {teams.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={player} onChange={(e) => setPlayer(e.target.value)} aria-label="Filter by player">
          <option value="">Everyone</option>
          {players.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        {sameCount > 0 && (
          <button
            className="ghost evidence-same-filter"
            aria-pressed={onlySame}
            onClick={() => setSameOnly((v) => !v)}
          >
            Same picture ({sameCount})
          </button>
        )}
        {checks && (
          <button className="ghost evidence-same-filter" aria-pressed={onlyTodo} onClick={() => setTodoOnly((v) => !v)}>
            Not checked ({todoCount})
          </button>
        )}
        {filtering && (
          <button
            className="ghost"
            onClick={() => { setTeam(''); setPlayer(''); setQuery(''); setSameOnly(false); setTodoOnly(false); }}
          >
            Clear
          </button>
        )}
        <span className="muted">
          {filtering
            ? `${filtered.length} of ${rows.length} · ${groupWord}`
            : `${rows.length} submitted · ${groupWord}`}
        </span>
      </div>

      {groups.length === 0 ? (
        <p className="muted">Nothing matches that.</p>
      ) : (
        <>
          <ul className="evidence-groups">
            {shown.map((g) => {
              const expanded = isOpen(g);
              const shots = g.items.length - g.pets;
              const left = checks ? g.items.filter((r) => !checks[r.id]) : [];
              return (
                <li key={g.key} className={expanded ? 'open' : undefined}>
                  <button
                    type="button"
                    className="evidence-group-head"
                    aria-expanded={expanded}
                    onClick={() => toggle(g.key)}
                  >
                    <span className="evidence-strip" aria-hidden="true">
                      {g.items.slice(0, STRIP).map((r) => (
                        <span key={r.id} className="evidence-strip-cell">{thumb(r, '')}</span>
                      ))}
                      {g.items.length > STRIP && (
                        <span className="evidence-strip-more">+{g.items.length - STRIP}</span>
                      )}
                    </span>
                    <span className="meta">
                      <strong>{g.tile_name}</strong>
                      <span className="coord">{squareLabel(g.tile_position, mode)}</span>
                      <span className="muted">
                        {g.team_name}
                        {shots > 0 && ` · ${shots} screenshot${shots === 1 ? '' : 's'}`}
                        {g.pets > 0 && ` · 🐾 pet traded`}
                        {' · latest '}{new Date(g.items[0].created_at).toLocaleString()}
                        {statusText(g.status)}
                      </span>
                      {!expanded && g.items.some((r) => r.same) && (
                        <span className="evidence-same">Same picture used twice</span>
                      )}
                      {checks && left.length === 0 && <span className="evidence-done">✓ Checked</span>}
                    </span>
                    <span className="evidence-group-toggle" aria-hidden="true">{expanded ? '▾' : '▸'}</span>
                  </button>
                  {expanded && <ul className="evidence-review">{g.items.map(item)}</ul>}
                  {expanded && left.length > 1 && (
                    <button type="button" className="ghost evidence-check-all" onClick={() => check(left.map((r) => r.id), true)}>
                      Mark all {left.length} as checked
                    </button>
                  )}
                </li>
              );
            })}
          </ul>

          {pageCount > 1 && (
            <div className="evidence-pager">
              <button
                className="ghost"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                ← Newer
              </button>
              <span className="muted">Page {page + 1} of {pageCount}</span>
              <button
                className="ghost"
                disabled={page >= pageCount - 1}
                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              >
                Older →
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
