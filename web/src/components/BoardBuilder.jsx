import MoreMenu from './MoreMenu.jsx';
import { Sheet, useNarrow } from './PhoneSheet.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GRID, colLetter, coordLabel, toPosition, fromPosition } from '../lib/board.js';
import { cardCells } from '../lib/bingo.js';
import { boardOrder, isLadder, jumpProblem, tileCell, LAST_TILE } from '../lib/snakes.js';
import {
  newDraft, draftFromRow, payloadFromDraft, payloadFromRow, ruleSummary, nameKey,
} from '../lib/tileDraft.js';
import TileIcon from './TileIcon.jsx';
import TileInfo from './TileInfo.jsx';
import TileForm from './TileForm.jsx';
import SnakesBoard from './snakes/SnakesBoard.jsx';
import { placeAtPosition, placePosition } from '../lib/territory.js';
import { REGIONS } from '../lib/territoryWorld.js';
import { PER_REGION, nextSquareIn, regionAt, tilesIn } from '../lib/regions.js';
import RegionBuilderMap from './regions/RegionBuilderMap.jsx';
import { statusLabel } from '../lib/status.js';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion.js';
import {
  tileGroups, replayTile, unavailableSetOptionIds, completedEachSetGroupNames,
  tileShowsPrices, pointsLabel,
} from '../lib/tileProgress.js';
import { adminTestTile, adminListBoardPresets } from '../lib/supabase.js';
import { millionsLabel, millionsToTenths } from '../lib/millions.js';

/**
 * Building a board by pointing at it.
 *
 * The paste box came from the spreadsheet: a hundred rows already existed as
 * text, and a form would have been a hundred forms. Three events in, the shape
 * of the job has changed — most squares are a task that has been run before,
 * and the work is choosing rather than typing. So this is the other half of the
 * same feature, not a replacement: the paste box still loads a board that
 * exists as text, and this fills one square at a time from the catalogue.
 *
 * Every click is a write. `admin_set_tile` upserts one square, so a half-built
 * board is a real, resumable thing rather than browser state that a closed tab
 * takes with it — which matters when a hundred squares is an evening of work
 * and two organisers might split it.
 *
 * The catalogue is deliberately not scoped to a game. A tile is a task; which
 * board it lands on this time belongs to the square, not to the task.
 */
const NO_JUMPS = [];
const NO_SQUARES = new Map();

const jumpWords = (j) => (isLadder(j)
  ? `🪜 Ladder from tile ${j.from} up to ${j.to}`
  : `🐍 Snake from tile ${j.from} down to ${j.to}`);

export default function BoardBuilder({
  game, tiles, library, libraryError, busy,
  onSetTile, onClearTile, onSwapTiles, onSaveLibraryTile, onDeleteLibraryTile,
  onAutofillBoard, onShuffleBoard, onReshuffleBoard, onClearBoard,
  onSaveBoard, onLoadBoard, onDeleteBoard, jumps = [], jumpEdit = null, onSaveJumps,
  homes = null,
}) {
  const phone = useNarrow('(max-width: 900px)');
  // Saved boards. Held here rather than in the console's own slices because
  // nothing outside this panel reads them, and re-fetching a list of names
  // after a save is cheaper than teaching the refresh machinery a sixth slice.
  const [presets, setPresets] = useState([]);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [saveName, setSaveName] = useState('');

  const reloadPresets = useCallback(async () => {
    try {
      setPresets(await adminListBoardPresets());
    } catch {
      // A board that cannot list its saves is still a board worth building;
      // the failure surfaces the moment anything is actually pressed.
      setPresets([]);
    }
  }, []);

  useEffect(() => { reloadPresets(); }, [reloadPresets]);
  const [at, setAt] = useState(null);           // { row, col } | null
  const [query, setQuery] = useState('');
  // Show the board the way a team will see it once they lock a square in:
  // artwork only, no captions. Off by default — the names are what you build
  // with, this is what you check with.
  const [playerView, setPlayerView] = useState(false);
  // null | { what: 'square' | 'library', id, from, was, draft }
  //   id   — the catalogue entry the save writes to, null to insert a new one.
  //   from — the entry the draft was seeded from, for the copy this becomes.
  //   was  — square form only: the name the square already had, so that keeping
  //          it is not read as taking a name the catalogue has spoken for.
  const [editing, setEditing] = useState(null);

  // Three states, not two.
  //
  //   before  — setup/placement: the whole board is yours, and so are the
  //             board-level tools that deal, clear and load one.
  //   live    — active: a square nobody has locked in can still be fixed, which
  //             is what makes a wrong drop list spotted in the second hour
  //             something other than permanent. A claimed square cannot: the
  //             database refuses it, and would silently reset a set tile's
  //             collected evidence if it did not (see 20260913010000).
  //             Whole-board tools are gone here — every one of them is refused
  //             mid-game, and offering a button that cannot work is worse than
  //             not offering it.
  //   after   — finished: nothing to fix, and rewriting a tile would only make
  //             the record of the match lie.
  const live = game.status === 'active';
  const locked = !live && game.status !== 'setup' && game.status !== 'placement';
  // 10 for battleships; a bingo card can be anything from 3 to 10.
  const size = game.grid_size ?? GRID;
  // Only the saved boards this game can load: admin_apply_board_preset refuses
  // a board of another size, or a region board on a card (and the other way
  // round), so offering one is offering an error.
  const fitting = presets.filter((p) => p.grid_size === size
    && Boolean(p.regions) === (game.mode === 'regions'));
  const otherSizes = presets.length - fitting.length;

  // Snakes and Ladders: the same hundred squares, numbered along the snake
  // path (the position IS the tile number) -- and a snake's head or a ladder's
  // foot needs no task, because landing there moves a team straight on.
  const snakes = game.mode === 'snakes';
  const jumpStarts = useMemo(
    () => new Map(snakes ? jumps.map((j) => [Number(j.from), Number(j.to)]) : []),
    [snakes, jumps]
  );
  // Territory: an 8x8 card whose squares are the map's places (lib/territory.js),
  // so a square is called by its place. A team's home needs no task, the way a
  // snake's head does not: nobody can take it. `homes` is Map placeKey ->
  // team name; `homeSquares` the same by position.
  const territory = game.mode === 'territory';
  const homeSquares = useMemo(
    () => new Map(territory && homes ? [...homes].map(([key, team]) => [placePosition(key), team]) : []),
    [territory, homes]
  );
  // Region Bingo: no card at all. Each region owns a block of squares
  // (lib/regions.js) and is built on the map (RegionBuilderMap), so a square
  // is called by its region, "Misthalin 3", and none of them needs no task.
  const regions = game.mode === 'regions';
  // The squares that need no task, whichever mode makes them so.
  const noTask = snakes ? jumpStarts : regions ? NO_SQUARES : homeSquares;
  const need = size * size - noTask.size;
  // Tiles left on a jump start (or a home) by an older layout or a loaded
  // board: never played, and worth clearing so the board says what is really
  // on it.
  const stranded = tiles.filter((t) => noTask.has(t.position));
  const filled = tiles.length - stranded.length;
  const regionsFilled = regions ? new Set(tiles.map((t) => regionAt(t.position)).filter(Boolean)).size : 0;
  const squareLabel = (row, col) => (snakes ? `Tile ${toPosition(row, col)}`
    : territory ? placeAtPosition(toPosition(row, col))?.name ?? coordLabel(row, col)
      : regions ? regionSquareLabel(toPosition(row, col), tiles)
        : coordLabel(row, col));

  const byPosition = useMemo(
    () => new Map(tiles.map((t) => [t.position, t])),
    [tiles]
  );
  const current = at ? byPosition.get(toPosition(at.row, at.col)) : null;

  // Snakes and ladders, dragged on the player view before the game starts.
  // `jumpEdit` is Admin's draft (useJumpDraft), shared with the Snakes and
  // ladders card's list, so a change here is a change there and the same Save
  // sends both. Nothing reaches the players until that Save.
  //
  //   jumpPicked -- the row key of the one tapped, for its Remove button
  //   jumpDrag   -- { key, end: 'from' | 'to', n }: an end on its way to n
  //   adding     -- { from: null | n }: + Add, waiting for its two squares
  //   jumpNote   -- why the last drop or tap was refused
  const canEditJumps = snakes && playerView && Boolean(jumpEdit?.editable);
  const [jumpPicked, setJumpPicked] = useState(null);
  const [jumpDrag, setJumpDrag] = useState(null);
  const [adding, setAdding] = useState(null);
  const [jumpNote, setJumpNote] = useState(null);
  useEffect(() => {
    if (canEditJumps) return;
    setJumpPicked(null); setJumpDrag(null); setAdding(null); setJumpNote(null);
  }, [canEditJumps, game.id]);

  const editJumps = jumpEdit?.preview ?? NO_JUMPS;
  const pickedJump = editJumps.find((j) => j.key === jumpPicked) ?? null;
  const draggedFrom = jumpDrag ? editJumps.find((j) => j.key === jumpDrag.key) : null;
  const dragged = draggedFrom ? { ...draggedFrom, [jumpDrag.end]: jumpDrag.n } : null;
  // Judged on its own, not with the rest of the list: a row half typed in
  // the card above must not make every drag on the board look refused.
  const dragProblem = dragged
    ? jumpProblem(editJumps.filter((j) => j.key !== dragged.key), dragged)
    : null;
  // While an end is dragged to a square it may go to, the board draws it
  // there; on a square it may not, it stays where it last could go.
  const boardJumps = dragged && !dragProblem
    ? editJumps.map((j) => (j.key === dragged.key ? dragged : j))
    : jumps;
  const jumpGrips = canEditJumps ? {
    picked: jumpPicked,
    // Choosing squares for a new one: the grips let taps through to them.
    adding: Boolean(adding),
    drag: jumpDrag && { ...jumpDrag, ok: !dragProblem },
    onDrag: (d) => {
      setJumpNote(null); setAdding(null); setJumpPicked(d.key); setJumpDrag(d);
    },
    // Worked out again from the square it was let go on, not from this
    // render's `dragged`, which a fast release can beat.
    onDrop: (d) => {
      setJumpDrag(null);
      const was = editJumps.find((j) => j.key === d.key);
      if (!was || was[d.end] === d.n) return;
      const moved = { ...was, [d.end]: d.n };
      const problem = jumpProblem(editJumps.filter((j) => j.key !== d.key), moved);
      if (problem) setJumpNote(problem);
      else jumpEdit.setRow(d.key, d.end, d.n);
    },
    onTap: (key) => {
      setAdding(null); setJumpNote(null);
      setJumpPicked((k) => (k === key ? null : key));
    },
    onCancel: () => setJumpDrag(null),
  } : null;

  // + Add: the first square tapped is where it starts, the second where it
  // ends -- higher up makes a ladder, lower down a snake.
  function addAt(n) {
    setJumpNote(null);
    if (adding.from == null) {
      const problem = n === LAST_TILE
        ? 'Nothing can start on tile 100: the game ends there.'
        : editJumps.some((j) => j.from === n)
          ? `A snake or ladder already starts on tile ${n}.`
          : null;
      if (problem) setJumpNote(problem);
      else setAdding({ from: n });
      return;
    }
    // The start tapped again: pick a different one.
    if (n === adding.from) { setAdding({ from: null }); return; }
    const problem = jumpProblem(editJumps, { from: adding.from, to: n });
    if (problem) { setJumpNote(problem); return; }
    setJumpPicked(jumpEdit.addRow(adding.from, n));
    setAdding(null);
  }

  /**
   * Where each task already sits on this board, by name.
   *
   * Keyed on the name rather than on `library_id` so that even an older board
   * whose squares predate the catalogue link still gets a useful answer here.
   *
   * The square being edited is left out. Re-picking the tile a square already
   * holds is a no-op, not a clash, and flagging it would make the entry you
   * came here to confirm look like the one thing you may not choose.
   *
   * Autofill needs no part of this: its `pool` already excludes every name the
   * board holds and deals each entry at most once. This is for the one route
   * that has no check of its own — clicking an entry onto a second square.
   */
  const placedAt = useMemo(() => {
    const map = new Map();
    for (const t of tiles) {
      if (current && t.position === current.position) continue;
      const key = nameKey(t.name);
      // First wins: on a board that already holds a task twice, naming the
      // earlier square is the more useful half of "it is already somewhere".
      if (!key || map.has(key)) continue;
      const { row, col } = fromPosition(t.position);
      map.set(key, snakes ? `Tile ${t.position}`
        : territory ? placeAtPosition(t.position)?.name ?? coordLabel(row, col)
          : regions ? regionSquareLabel(t.position, tiles)
            : coordLabel(row, col));
    }
    return map;
  }, [tiles, current, snakes, territory, regions]);

  /**
   * The artwork, which is the whole of what a player sees.
   *
   * Once a team locks a square in, the name goes onto the card in the side
   * column and the board itself shows the icon and nothing else. Two squares
   * carrying the same picture are therefore two squares a team cannot tell
   * apart at a glance on the board they spend the event looking at — and it is
   * invisible here, where every cell is captioned with its name.
   *
   * Not an error. A hundred squares against the icons that exist will repeat,
   * and repeating a boss across two of its drops is reasonable. It is worth
   * seeing before an event rather than hearing about during one.
   */
  const artwork = useMemo(() => {
    const uses = new Map();
    for (const t of tiles) if (t.icon) uses.set(t.icon, (uses.get(t.icon) ?? 0) + 1);
    const shared = new Set([...uses].filter(([, n]) => n > 1).map(([slug]) => slug));
    return {
      missing: tiles.filter((t) => !t.icon).length,
      sharedSquares: tiles.filter((t) => t.icon && shared.has(t.icon)).length,
    };
  }, [tiles]);

  /**
   * The catalogue, filtered and then ordered by how well it answers.
   *
   * Filtering searches the drops as well as the name, because the way an
   * organiser remembers a tile is often the loot on it rather than the wording
   * of the task. That is what makes the ordering necessary: a search for a
   * tile by name would return it alongside every tile that merely lists the
   * same drop, in the catalogue's own most-used-first order, so the one you
   * typed the name of could sit anywhere in forty rows.
   *
   * Four tiers, name first — an exact name, then a name that starts with what
   * was typed, then one that contains it, then everything matched only by its
   * drops or description.
   *
   * The sort is stable, so within a tier the catalogue's most-used-first order
   * survives untouched. That matters more than it looks: most-used-first is
   * itself a useful ranking, and this only overrides it where the name says
   * something stronger.
   */
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const words = q.split(' ').filter(Boolean);

    const scored = [];
    for (const entry of library) {
      if (words.length === 0) { scored.push({ entry, rank: 0 }); continue; }

      const haystack = [
        entry.name, entry.icon ?? '', entry.description ?? '',
        ...(entry.options ?? []).map((o) => `${o.grp ?? ''} ${o.label}`),
      ].join(' ').toLowerCase();
      if (!words.every((word) => haystack.includes(word))) continue;

      // Ranked on the whole query against the name, not word by word: "raids
      // purples" should favour the tile called that over one whose drop list
      // happens to contain both words apart.
      const name = (entry.name ?? '').toLowerCase();
      const rank = name === q ? 0
        : name.startsWith(q) ? 1
          : name.includes(q) ? 2
            : 3;
      scored.push({ entry, rank });
    }

    return scored.sort((a, b) => a.rank - b.rank).map((s) => s.entry);
  }, [library, query]);

  /**
   * The catalogue entry this draft would collide with, if any.
   *
   * Names are the catalogue's identity — the unique index is on them — so a
   * copy saved under its original name is refused. That is the right answer,
   * but it arrives after a round trip and reads like a fault. Said here, while
   * the name field is still under the cursor, it reads as the instruction it
   * actually is: give the new one a name of its own.
   *
   * Both forms, not just the catalogue one. The square form has no unique index
   * to run into -- two squares may hold the same tile -- but since a square is
   * filed in the catalogue as it is saved, a name that is spoken for is a worse
   * problem there than a refusal. `saveSquare` matches on the name, so a tile
   * typed under an existing entry's name would be linked to that entry: the
   * square would claim a provenance it does not have, and the entry's use count
   * would be bumped for a tile nobody took from it.
   *
   * For a square the test is whether the name has been *taken*, not whether it
   * is shared -- `editing.was` is the name the square already had, and keeping
   * it is never a clash. Deliberately not `editing.id`, which looks like the
   * same question and is not: a brand-new one-off tile has `editing.id` null
   * regardless of whether its name is already catalogued, so an id-keyed check
   * would misread "this name is taken" as "nothing to compare against".
   */
  const clash = useMemo(() => {
    if (!editing) return null;
    const key = nameKey(editing.draft.name);
    if (!key) return null;
    if (editing.what === 'square' && key === nameKey(editing.was ?? '')) return null;
    return library.find((e) => e.id !== editing.id && nameKey(e.name) === key) ?? null;
  }, [editing, library]);

  // Two different problems wearing the same error. Clashing with the tile you
  // started from means you have not renamed the copy yet, and the way out is
  // right there in the form; clashing with some third tile means the name is
  // simply spoken for.
  const clashMessage = !clash ? null
    : clash.id === editing?.from?.id
      ? `This is still called "${clash.name}". Give the new tile a name of its own, `
        + `or use "Update ${clash.name} instead" to change that entry.`
      : `The catalogue already has a different tile called "${clash.name}". Pick another name.`;

  /**
   * The catalogue entry that already answers to this draft's name, if any.
   *
   * Saving a square files it in the catalogue too, and "always" has to mean
   * "whenever it is new": the catalogue's identity is its name -- a unique
   * index on it -- and admin_save_library_tile refuses a second entry under a
   * name it already holds. Leaving that entry alone is also the right answer
   * on its own terms, and the one admin_import_board_to_library already takes:
   * an entry may have been tidied, reworded or re-priced since, and one square's
   * copy of it is not the authority on any of that.
   *
   * Keyed on the name alone rather than on the entry the square came from, so
   * renaming a square's tile files the new name as a new entry and leaves the
   * old one standing -- which is what the catalogue form does with a rename
   * too.
   */
  /**
   * Whether this database keeps "Only from" lists (20261121160000_only_from.sql):
   * the rows carry `drop_from` once it does. Then every save from the form
   * says what the box says, so an empty box is "from any monster" and never
   * "whatever the catalogue entry has". Without the migration, saves go on
   * exactly as before.
   */
  const fromKnown = library.some((e) => 'drop_from' in e) || tiles.some((t) => 'drop_from' in t);
  const withFrom = (draft) => (fromKnown && draft.dropFrom == null ? { ...draft, dropFrom: '' } : draft);

  const catalogued = useMemo(() => {
    if (!editing || editing.what !== 'square') return null;
    const key = nameKey(editing.draft.name);
    if (!key) return null;
    return library.find((e) => nameKey(e.name) === key) ?? null;
  }, [editing, library]);

  /**
   * The next square with nothing on it, so filling a board is one click per
   * square rather than two. Starts after the square just filled and wraps;
   * returns null once the board is full, which is what stops the selection
   * jumping somewhere arbitrary at the end.
   */
  //
  // Walks the card in reading order rather than by position number: positions
  // keep the 10-column numbering at every card size, so on a 5x5 bingo they
  // run 1-5, 11-15, ... and "position + 1" is not always a square on the card.
  // A snakes board walks the path, 1 to 100, past the squares that need no task.
  function nextEmptyAfter(position) {
    // Region Bingo: the next task of the same region, so the panel stays
    // ready for another one there. `tiles` is still the list from before this
    // write landed, so the square just filled is counted as taken by hand.
    if (regions) {
      const next = nextSquareIn([...(tiles ?? []), { position }], regionAt(position));
      return next == null ? null : fromPosition(next);
    }
    const order = snakes
      ? Array.from({ length: LAST_TILE }, (_, i) => i + 1).filter((n) => !jumpStarts.has(n))
      : cardCells(size).map((c) => c.position).filter((n) => !noTask.has(n));
    const from = order.indexOf(position);
    for (let step = 1; step <= order.length; step += 1) {
      const p = order[(from + step) % order.length];
      if (!byPosition.has(p)) return fromPosition(p);
    }
    return null;
  }

  /**
   * The last square changed, and what was on it before.
   *
   * Every click here is a write, which is what makes a half-built board a real
   * resumable thing rather than browser state — and also what makes a misclick
   * permanent. The way back was Clear square then find the tile again and place
   * it, which is a lot of work to undo one press, and impossible if you have
   * already forgotten what was there.
   *
   * One level deep on purpose. The mistake this catches is the one you have
   * just noticed; a stack would invite treating the board as editable history,
   * which it is not — the writes are already in the database and another
   * organiser may be filling squares at the same time.
   *
   * Cleared by the bulk actions below. Offering "undo J10" after "remove every
   * tile" would restore one square into a board that no longer exists.
   */
  // A square:  { row, col, label, prev }
  // A move:    { swap: true, from, to, label, moved, swapped } -- undone by
  //            swapping back, which is the same write the other way round.
  const [undo, setUndo] = useState(null);

  /**
   * The tile in your hand, if there is one.
   *
   * A slayer tile across ten squares was ten rounds of: click the square, find
   * the tile in a list of a hundred and fifty, click it. The finding was the
   * expensive part and it was the part being repeated -- the answer had not
   * changed between one square and the next.
   *
   * So a tile can be picked up. While one is held, a square is not something
   * you select but something you fill, and the panel stops being about a square
   * at all. That is a mode, and modes lie unless they are loud: this one says
   * what it is holding in a banner across the top of the board, marks every
   * square as a target, and puts itself down on Escape, on the banner's own
   * button, or by picking the tile up again.
   *
   * `lastPlaced` is what makes it discoverable without costing the rows a third
   * button. You place one tile the old way and the offer to keep placing it is
   * right there next to the undo, at the moment it has become obvious that you
   * are about to do it again.
   */
  const [held, setHeld] = useState(null);          // catalogue entry | null
  const [lastPlaced, setLastPlaced] = useState(null);

  /**
   * Moving a tile that is already on the board.
   *
   * Changing where a tile sits used to mean replacing it twice: the square it
   * should go to, then the square it came from, each time finding the tile in
   * the catalogue again. Now it is dragged. Dropped on a square with a tile,
   * the two trade places; on an empty one, it simply moves.
   *
   * Dragging is the quick way, and `moving` is the other: the square panel's
   * "Move" button picks the tile up, and the next square clicked (or reached
   * with the arrows and Enter) is where it goes. That is the way for a
   * keyboard, and for a phone where a long press is fiddly.
   *
   * Before the start only. Mid-game a square's place is part of the game --
   * a battleship sits on coordinates, a bingo line is made of squares -- and
   * the database refuses it anyway.
   */
  const [moving, setMoving] = useState(null);      // { row, col } | null
  const canMove = !live && Boolean(onSwapTiles);
  // One thing in hand at a time: picking a catalogue tile up puts a moving
  // one down.
  useEffect(() => { if (held) setMoving(null); }, [held]);

  /**
   * Bring the panel into view when it is underneath the board rather than
   * beside it.
   *
   * Below the wide breakpoint the panel stacks under ten rows of squares, far
   * enough down that clicking a square updates something off screen -- which
   * reads as the click having done nothing at all.
   *
   * Only on a square chosen DELIBERATELY. The auto-advance after each placement
   * sets `at` directly and deliberately does not come through here: a board
   * filled a square at a time would otherwise scroll the page on every press.
   *
   * Lands the panel just under halfway down, not at the top, so the bottom of
   * the board stays visible above it -- the next square to click is on it.
   */
  const panelRef = useRef(null);
  const reducedMotion = usePrefersReducedMotion();

  function revealPanel() {
    const panel = panelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    // Already on screen enough to be read: leave the scroll where it is rather
    // than nudging the page on every click.
    if (rect.top < window.innerHeight * 0.8) return;
    window.scrollTo({
      top: Math.max(0, rect.top + window.scrollY - window.innerHeight * 0.45),
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }

  // Escape is the way out of every mode this app has. Bound while something is
  // held and not while the form is open, which has its own Cancel and would
  // otherwise lose a half-typed tile to a stray key.
  useEffect(() => {
    if ((!held && !moving) || editing) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') { setHeld(null); setMoving(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [held, moving, editing]);

  function remember(row, col) {
    const position = toPosition(row, col);
    const prev = byPosition.get(position) ?? null;
    // Region Bingo: a task just added has no square name worth repeating
    // ("Kandarin, new task"); what it undoes is the region gaining one.
    const added = regions && !prev;
    setUndo({
      row, col,
      label: added ? REGION_NAME.get(regionAt(position)) ?? squareLabel(row, col) : squareLabel(row, col),
      prev,
      added,
    });
  }

  async function undoLast() {
    if (!undo) return;
    if (undo.swap) {
      if (await onSwapTiles(undo.to, undo.from)) { setUndo(null); setAt(undo.from); }
      return;
    }
    const { row, col, prev } = undo;
    // Restoring is the same write as placing, so it goes through the same
    // guard: a refused restore leaves the offer standing rather than claiming
    // to have put something back.
    const ok = prev
      ? await onSetTile(row, col, payloadFromRow(prev, { libraryId: prev.library_id }))
      : await onClearTile(row, col);
    if (ok) { setUndo(null); setAt({ row, col }); }
  }

  // Every handler below moves on only if the write actually landed. The parent
  // resolves these to a boolean rather than throwing, and a refused save that
  // still closed the form and advanced the selection is indistinguishable from
  // a successful one — which is exactly how a tile goes missing.

  /**
   * Whether a dragged tile may land on this square. Anywhere on the board,
   * except a snake's head or a ladder's foot, which needs no task; a tile left
   * on one can still be dragged off it.
   */
  const canDropOn = (position) => !noTask.has(position);

  /**
   * Move the tile on `fromPos` to `toPos`, swapping with whatever is there.
   * The undo is remembered only once the write has landed: a refused move
   * changed nothing, so there is nothing to offer back.
   */
  async function moveTile(fromPos, toPos) {
    if (fromPos === toPos || !canDropOn(toPos)) return false;
    const tile = byPosition.get(fromPos);
    if (!tile) return false;
    const from = fromPosition(fromPos);
    const to = fromPosition(toPos);
    const other = byPosition.get(toPos) ?? null;
    const ok = await onSwapTiles(from, to);
    if (ok) {
      // Region Bingo across regions: the regions are what moved, and a task
      // number read before the move would be stale after it.
      const across = regions && regionAt(fromPos) !== regionAt(toPos);
      const name = (p, row, col) => (across ? REGION_NAME.get(regionAt(p)) : squareLabel(row, col));
      setUndo({
        swap: true, from, to,
        label: `${name(fromPos, from.row, from.col)} ${other ? '↔' : '→'} ${name(toPos, to.row, to.col)}`,
        backTo: across ? REGION_NAME.get(regionAt(fromPos)) : null,
        moved: tile.name, swapped: other?.name ?? null,
      });
      setMoving(null);
      setEditing(null);
      setAt(to);
    }
    return ok;
  }

  const drag = useTileDrag({
    attached: !locked,
    enabled: canMove && !held && !moving && !editing && !busy,
    panelRef,
    tileAt: (position) => byPosition.get(position),
    canDropOn,
    onDrop: moveTile,
  });

  /** Put one tile on the selected square and move to the next empty one. */
  async function placePayload(payload) {
    if (!at) return false;
    const position = toPosition(at.row, at.col);
    remember(at.row, at.col);
    const ok = await onSetTile(at.row, at.col, payload);
    if (ok) setAt(nextEmptyAfter(position));
    return ok;
  }

  const place = (entry) => {
    setLastPlaced(entry);
    return placePayload(payloadFromRow(entry, { libraryId: entry.id }));
  };

  /**
   * Fill one square with the tile being held.
   *
   * Deliberately not `placePayload`: that one advances to the next empty square
   * because it is answering "what shall I fill next", and here your hand has
   * already answered that -- the next square is the one you click. Advancing
   * would move a selection nobody is looking at.
   *
   * A claimed square is refused rather than skipped quietly, the same as
   * everywhere else: the database would refuse it anyway, and the cell is
   * already marked as one that cannot move.
   */
  async function paint(row, col) {
    const existing = byPosition.get(toPosition(row, col));
    if (live && existing?.claimed) return;
    if (noTask.has(toPosition(row, col))) return;
    remember(row, col);
    await onSetTile(row, col, payloadFromRow(held, { libraryId: held.id }));
  }

  /**
   * Put the tile on the square, and keep it.
   *
   * There used to be a second button for the keeping, and it was the wrong
   * shape: a tile worth typing out is a tile worth having on the next board,
   * and the one press that says so was the one easiest to forget -- so the
   * work of writing a tile was quietly thrown away by default. Now the square
   * and the catalogue are filled by the same press.
   *
   * An entry that already exists is left exactly as it is; see `catalogued`
   * for why. The square still links to it either way, so it knows where its
   * tile came from and the entry's use count keeps counting.
   *
   * Catalogue first, because the square wants the new entry's id. A refused
   * catalogue write stops here with the form still open and the error on it,
   * rather than leaving a square filled from an entry that does not exist.
   */
  async function saveSquare() {
    let libraryId = catalogued?.id ?? null;
    if (!libraryId) {
      libraryId = await onSaveLibraryTile(null, payloadFromDraft(withFrom(editing.draft)));
      if (!libraryId) return;
    }
    const payload = payloadFromDraft(withFrom(editing.draft), { libraryId });
    remember(at.row, at.col);
    if (await onSetTile(at.row, at.col, payload)) setEditing(null);
  }

  /**
   * Write the catalogue entry, then put it on the square you came from.
   *
   * `targetId` is null for the normal path, which is what makes editing an
   * entry produce a second one: the list hands the form a copy of a tile rather
   * than the tile, so "this task but five screenshots" stops being a choice
   * between the old wording and the new one. Passing the original's id is the
   * deliberate exception, for fixing a typo or a wording.
   *
   * Placing afterwards is the other half. Editing an entry from the list almost
   * always starts with a square in mind — that is why the square was selected —
   * and having to find the new tile in a catalogue of a hundred and click it
   * again was a step that knew the answer already.
   */
  async function saveLibrary(targetId = editing.id ?? null) {
    const payload = payloadFromDraft(withFrom(editing.draft));
    const id = await onSaveLibraryTile(targetId, payload);
    if (!id) return;
    setEditing(null);
    // The id goes with it, so the square knows which entry it came from.
    if (at) await placePayload(payloadFromDraft(withFrom(editing.draft), { libraryId: id }));
  }

  if (locked) {
    return (
      <section className="card">
        <h2>Board builder</h2>
        <p className="muted">
          Tiles are locked once the game is {statusLabel(game.status)}. Below is
          the board that is running.
        </p>
        {regions ? (
          <RegionBuilderMap tiles={tiles} at={null} onPick={() => {}} onClose={() => {}} live />
        ) : (
          <BuilderGrid size={size} tiles={byPosition} at={null} onPick={() => {}}
                       snakes={snakes} jumpStarts={jumpStarts}
                       territory={territory} homeSquares={homeSquares}
                       regions={regions} />
        )}
      </section>
    );
  }

  // Not a hook: this sits below the locked view's early return.
  const closeSquare = () => { setAt(null); setEditing(null); };

  function pick(row, col, source) {
    // Holding a tile makes a square something you fill, not something
    // you select -- so the selection is left exactly where it was and
    // the panel goes on describing what is in your hand.
    if (held) { paint(row, col); return; }
    // Moving a tile: a click (or Enter) is where it goes. The arrow keys only
    // walk the board, so reaching the target does not drop it on the way.
    if (moving) {
      if (source === 'keyboard') { setAt({ row, col }); return; }
      // Back on the square it came from: put it down where it was.
      if (moving.row === row && moving.col === col) { setMoving(null); return; }
      moveTile(toPosition(moving.row, moving.col), toPosition(row, col));
      return;
    }
    setAt({ row, col });
    setEditing(null);
    // Pointer only. The keyboard path moves focus to the cell it lands
    // on, and the browser scrolls a focused element into view -- so a
    // reveal here would be immediately undone, and the two would fight
    // over the scroll position on every arrow press.
    if (source === 'pointer') revealPanel();
  }

  const canView = !regions && (tiles.length > 0 || Boolean(snakes && jumpEdit?.editable));
  const viewLabel = playerView ? 'Back to names' : 'See it as a player does';
  const noCatalogue = library.length === 0 || Boolean(libraryError);
  const fill = () => { setUndo(null); onAutofillBoard(); };
  const shuffle = () => { setUndo(null); onShuffleBoard(); };
  const randomize = () => { setUndo(null); onReshuffleBoard(); };

  return (
    <section className="card">
      <header className="page-head">
        <div>
          <h2>Board</h2>
          <p className="muted">
            {live ? (
              <>
                The game is running. A square no team has locked in can still be
                fixed; a claimed one is marked and cannot be changed.
              </>
            ) : regions ? (
              <>
                {filled} task{filled === 1 ? '' : 's'} in {regionsFilled} of {REGIONS.length} regions.
                {regionsFilled < REGIONS.length && (
                  <span className="to-do">
                    {' '}{REGIONS.length - regionsFilled} region{REGIONS.length - regionsFilled === 1 ? '' : 's'} still
                    {REGIONS.length - regionsFilled === 1 ? ' needs' : ' need'} a task.
                  </span>
                )}
              </>
            ) : territory ? <>{filled} of {need} places have a task.</>
              : <>{filled} of {need} squares filled.</>}
          </p>
        </div>
        {!live && (
          <button type="button" className="ghost" onClick={() => setPresetsOpen(true)}>Saved boards</button>
        )}
      </header>
      {/* The rules of the screen, shut: they are for a first visit (CardHead). */}
      {!live && (
        <details className="card-more">
          <summary>How this works</summary>
          <p className="muted">
            {regions && <>Press a region on the map to see its tasks and add more — as many as you like, up
              to {PER_REGION} in a region. Every region needs at least one; the ones still under the
              fog have none yet. Points are set on the Points page.</>}
            {territory && filled === 0 && ' The map starts with no tasks. Deal them at random from the catalogue, load a saved board, or give each place its own.'}
            {!regions && filled < need && (territory
              ? ' Click a place, then a tile to make it that place’s task.'
              : ' Click an empty square, then a tile to put in it.')}
            {!regions && filled > 0 && ' Drag a tile to move it; dropped on another tile, the two swap places.'}
            {snakes && jumpStarts.size > 0 && ` The ${jumpStarts.size} snake heads and ladder bottoms need no task.`}
            {snakes && jumpStarts.size === 0 && ' Place the snakes and ladders first: their squares need no task.'}
            {territory && homeSquares.size > 0 && ` The ${homeSquares.size} homes need no task: nobody can take them.`}
            {territory && ' Each square is a place on the map, region by region.'}
            {!regions && ' Arrow keys move around the board; Enter opens the square.'}
          </p>
        </details>
      )}
      {/* On a phone the board comes first: one button, the rest in its menu. */}
      {phone && !regions && (
        <div className="builder-phone-tools">
          {playerView ? (
            <button className="ghost" onClick={() => setPlayerView(false)}>{viewLabel}</button>
          ) : !live && filled < need ? (
            <button disabled={busy || noCatalogue} onClick={fill}>
              Fill {need - filled} empty square{need - filled === 1 ? '' : 's'}
            </button>
          ) : canView && (
            <button className="ghost" onClick={() => setPlayerView(true)}>{viewLabel}</button>
          )}
          <MoreMenu
            label="More for the board"
            title="Board"
            className="ghost more-button"
            disabled={busy}
            items={[
              canView && !playerView && !live && filled < need
                && { key: 'view', label: viewLabel, onSelect: () => setPlayerView(true) },
              !live && tiles.length > 1 && {
                key: 'shuffle', label: 'Shuffle', note: 'The same tiles in other squares', onSelect: shuffle,
              },
              !live && tiles.length > 0 && {
                key: 'randomize', label: 'Randomize', note: 'New tiles from the catalogue',
                disabled: noCatalogue, onSelect: randomize,
              },
            ]}
          />
        </div>
      )}
      {/* A region board is already the players' map: nothing to toggle. */}
      {canView && (!phone || playerView || (snakes && jumpEdit?.editable)) && (
        <p className="builder-view-toggle">
          {!phone && (
            <button className="ghost" onClick={() => setPlayerView((v) => !v)}>{viewLabel}</button>
          )}
          {!playerView && snakes && jumpEdit?.editable && (
            <span className="muted">There you can drag the snakes and ladders.</span>
          )}
          {playerView && (
            <span className="muted">
              {snakes
                ? 'The board as a team sees it, snakes and ladders included.'
                : 'Artwork only — what a team sees once they lock a square in.'}
              {artwork.sharedSquares > 0 && (
                <> <b>{artwork.sharedSquares}</b> squares share a picture with
                  another.</>
              )}
              {artwork.missing > 0 && (
                <> <b>{artwork.missing}</b> have no artwork and fall back to the
                  stand-in.</>
              )}
              {artwork.sharedSquares === 0 && artwork.missing === 0
                && ' Every square has its own picture.'}
            </span>
          )}
        </p>
      )}


      {/* Saved boards.

          A board is an evening's work, and nothing could rebuild one: the
          random deal cannot repeat a tile, so a board that spends eighteen
          squares on four repeated tiles is not something any amount of
          re-dealing will produce again.

          Every press in here closes the sheet first: loading, replacing and
          deleting each ask in a dialog, and what came of it is said at the
          top of the page, which the sheet would be covering. */}
      {!live && presetsOpen && (
        <Sheet label="Saved boards" className="dialog-sheet" onClose={() => setPresetsOpen(false)}>
          <header className="sheet-head">
            <h2>Saved boards</h2>
            <button type="button" className="ghost" onClick={() => setPresetsOpen(false)}>Close</button>
          </header>
          {fitting.length > 0 && (
            <ul className="preset-list">
              {fitting.map((preset) => (
                <li key={preset.id}>
                  <span>
                    <strong>{preset.name}</strong>
                    <span className="muted">
                      {preset.squares} {regions ? 'task' : 'square'}{preset.squares === 1 ? '' : 's'}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="ghost"
                    disabled={busy}
                    onClick={() => { setPresetsOpen(false); setUndo(null); onLoadBoard(preset); }}
                  >
                    Load
                  </button>
                  <MoreMenu
                    label={`More for ${preset.name}`}
                    title={preset.name}
                    disabled={busy}
                    items={[{
                      key: 'delete', label: 'Delete', danger: true,
                      onSelect: async () => {
                        setPresetsOpen(false);
                        if (await onDeleteBoard(preset)) await reloadPresets();
                      },
                    }]}
                  />
                </li>
              ))}
            </ul>
          )}
          {fitting.length === 0 && (
            <p className="muted">
              No saved {regions ? 'region boards' : 'boards'}
              {!regions && otherSizes > 0 ? ` for a ${size}×${size} board` : ''} yet.
              {tiles.length === 0 && ' Build one and it can be kept here.'}
            </p>
          )}
          {otherSizes > 0 && (
            <p className="muted">
              {otherSizes} saved board{otherSizes === 1 ? ' is' : 's are'}
              {regions ? ' not a region board' : ' for another kind of board'}, so not listed.
            </p>
          )}
          {/* Offered only when there is something to save, and an existing
              name overwrites rather than making "V4 (2)" -- which is what
              makes this usable as a running save while a board is being
              built, rather than a thing you do once at the end. */}
          {tiles.length > 0 && (
            <form
              className="preset-save"
              onSubmit={async (e) => {
                e.preventDefault();
                const name = saveName.trim();
                if (!name || busy) return;
                const existing = presets.find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
                setPresetsOpen(false);
                if (await onSaveBoard(name, existing)) {
                  setSaveName('');
                  await reloadPresets();
                }
              }}
            >
              <label htmlFor="preset-name">Save the board you have now</label>
              <div>
                <input
                  id="preset-name"
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="Name this board"
                  maxLength={80}
                />
                <button type="submit" disabled={busy || !saveName.trim()}>Save</button>
              </div>
              <p className="muted">A name you already use is replaced, after asking.</p>
            </form>
          )}
        </Sheet>
      )}

      {/* The deals. Hidden once the game is live, when every one of them is
          refused, and not on a region board: tasks go in region by region, and
          the deal (20261116150000) deals nothing there. */}
      {!live && !regions && !phone && (
        <div className="builder-tools">
          {/* The deals, and the label they draw from, as one group.
           *
           * Together because the filter scopes the buttons: loose in the strip
           * it drifted next to "Save these 100 squares", where it reads as
           * being about the save. A control that changes what a button does has
           * to be beside that button. */}
          <div className="builder-deals">
            {/* Deals into the empty squares only, which is what makes it safe
                to press on a board somebody has already worked on -- and why
                it needs no confirmation. It is the first draft of a board,
                not the finished one: the point is to spend the evening on the
                dozen squares worth arguing about instead of all hundred. */}
            {filled < need && (
              <button
                disabled={busy || noCatalogue}
                onClick={fill}
                title={library.length === 0
                  ? 'The catalogue has no tiles to deal'
                  : undefined}
              >
                Fill the {need - filled} empty square
                {need - filled === 1 ? '' : 's'} at random
              </button>
            )}

            {/* Two ways to want a different board, and they are not the same
                question.

                SHUFFLE re-arranges the tiles that are on the board already.
                It never consults the catalogue, so it cannot leave a square
                empty, it keeps a task that is deliberately placed three
                times, and a one-off typed straight onto a square survives it.
                Nothing it does is recoverable from the catalogue and nothing
                it does needs to be: the hundred tiles coming out are the
                hundred that went in. Hence no dialog -- rearranging is the
                whole of what the button says it does.

                RE-DEAL throws the board away and draws a new one. On a
                hundred-square board from an eighty-six entry label that is
                eighty-six tiles and fourteen holes, because the deal will not
                repeat an entry. Worth having -- it is the only way to
                different TILES rather than different places -- and worth a
                dialog, which it has.

                In a .row rather than bare in the panel, which is a grid and
                would stretch them edge to edge. The full width belongs to the
                autofill above -- the press this panel is built around -- and
                a second bar the same size reads as a second primary action.
                Sized to their text, they sit with the other secondary buttons
                instead. */}
            {tiles.length > 0 && (
              <div className="row">
                {tiles.length > 1 && (
                  <button
                    className="ghost"
                    disabled={busy}
                    onClick={shuffle}
                    title={'Moves the tiles already on the board between the '
                           + 'squares they occupy. Nothing is added or removed.'}
                  >
                    Shuffle the {tiles.length} tiles on the board
                  </button>
                )}
                <button
                  className="ghost"
                  disabled={busy || noCatalogue}
                  onClick={randomize}
                  title={library.length === 0
                    ? 'The catalogue has no tiles to deal'
                    : 'Clears the board and draws a new one from the catalogue.'}
                >
                  Randomize
                </button>
              </div>
            )}
          </div>


        </div>
      )}

      {/* What is in your hand, said across the whole width of the board.
       *
       * Loud on purpose. While this is up, clicking a square fills it instead
       * of selecting it, which is not what the rest of this screen has taught
       * you -- and a mode you can forget you are in is how a board gets twelve
       * copies of one tile. Three ways out, all of them named here. */}
      {/* Tasks on a square nobody can stand on, said with the one press that
          tidies them. Only before the start: during a game nothing moves. */}
      {!live && stranded.length > 0 && (
        <p className="builder-undo">
          <span>
            <b>{stranded.length}</b> task{stranded.length === 1 ? ' sits' : 's sit'} on{' '}
            {territory
              ? <>a team&rsquo;s home ({stranded.map((t) => placeAtPosition(t.position)?.name).join(', ')}) —</>
              : <>a snake head or ladder bottom ({stranded.map((t) => t.position).join(', ')}) —</>}
            {' '}nobody lands there, so {stranded.length === 1 ? 'it is' : 'they are'} never played.
          </span>
          <button
            className="ghost"
            disabled={busy}
            onClick={async () => {
              setUndo(null);
              for (const t of stranded) {
                const { row, col } = fromPosition(t.position);
                if (!(await onClearTile(row, col))) break;
              }
            }}
          >
            Clear {stranded.length === 1 ? 'it' : 'them'}
          </button>
        </p>
      )}

      {held && (
        <p className="builder-holding">
          <TileIcon slug={held.icon} fallback={null} />
          <span>
            Holding <b>{held.name}</b> — {regions
              ? 'open a region and press its “Put … here” card.'
              : 'every square you click gets it.'}
          </span>
          <button className="ghost" onClick={() => setHeld(null)}>
            Put it down
          </button>
          <span className="muted">or press Escape</span>
        </p>
      )}

      {/* Moving a tile, said as loudly as holding one: until it lands, a
          click on the board puts it somewhere rather than selecting. */}
      {moving && byPosition.has(toPosition(moving.row, moving.col)) && (
        <p className="builder-holding">
          <TileIcon slug={byPosition.get(toPosition(moving.row, moving.col)).icon} fallback={null} />
          <span>
            Moving <b>{byPosition.get(toPosition(moving.row, moving.col)).name}</b> from{' '}
            {squareLabel(moving.row, moving.col)} — {regions
              ? 'open the region it goes to and press its “Move … here” card, or press another task to swap the two.'
              : 'click the square it goes to. A tile already there swaps places with it.'}
          </span>
          <button className="ghost" onClick={() => setMoving(null)}>
            Cancel
          </button>
          <span className="muted">or press Escape</span>
        </p>
      )}

      {/* Above the board rather than in the panel, because the panel changes
          shape three ways and the offer must not move or vanish with it. It
          says what it will put back, since "Undo" alone cannot be told apart
          from "undo the whole board". */}
      {undo && (
        <p className="builder-undo">
          <button className="ghost" disabled={busy} onClick={undoLast}>
            Undo {undo.added ? `the new task in ${undo.label}` : undo.label}
          </button>
          <span className="muted">
            {undo.swap
              ? undo.swapped
                ? <>Puts <b>{undo.moved}</b> and <b>{undo.swapped}</b> back where they were.</>
                : <>Moves <b>{undo.moved}</b> back to {undo.backTo ?? squareLabel(undo.from.row, undo.from.col)}.</>
              : undo.prev
                ? <>Puts <b>{undo.prev.name}</b> back on {undo.label}.</>
                : undo.added
                  ? <>Takes it out of {undo.label} again.</>
                  : <>Empties {undo.label} again.</>}
          </span>
          {/* The way into holding a tile, offered where it becomes obvious:
              you have just placed one, and the next thing you do is often
              place it again. Costs the catalogue rows nothing -- a third
              button on a row of a hundred and fifty would be read a hundred
              and fifty times to be used once. */}
          {lastPlaced && !held && (
            <button className="ghost" onClick={() => setHeld(lastPlaced)}>
              Keep placing {lastPlaced.name}
            </button>
          )}
        </p>
      )}

      {/* `jumps` is the draft while it has unsaved changes, so this board is
          their preview. Said right above it, with the Save, so a snake that
          is only dragged or typed is not taken for one that is saved. */}
      {snakes && jumpEdit?.dirty && (
        <div className="builder-draft-note">
          <span>Snakes and ladders changed — not saved yet. Players still see the old layout.</span>
          {jumpEdit.problem && <span className="error">{jumpEdit.problem}</span>}
          <span className="row">
            <button className="ghost" disabled={busy} onClick={jumpEdit.undo}>Undo changes</button>
            <button
              disabled={busy || Boolean(jumpEdit.problem)}
              onClick={() => onSaveJumps?.(jumpEdit.draft)}
            >
              Save snakes and ladders
            </button>
          </span>
        </div>
      )}

      {canEditJumps && (
        <div className="jump-bar" aria-live="polite">
          {jumpDrag ? (
            dragProblem
              ? <span className="error">{dragProblem}</span>
              : <span>{dragged && jumpWords(dragged)}</span>
          ) : adding ? (
            <>
              <span>
                {adding.from == null
                  ? 'Tap the square it starts on.'
                  : `Starts on tile ${adding.from}. Now tap where it ends: higher up for a ladder, lower down for a snake.`}
              </span>
              <button className="ghost" onClick={() => { setAdding(null); setJumpNote(null); }}>Cancel</button>
            </>
          ) : pickedJump ? (
            <>
              <span>{jumpWords(pickedJump)}. Drag either end to move it.</span>
              <button
                className="ghost danger"
                onClick={() => { jumpEdit.removeRow(pickedJump.key); setJumpPicked(null); }}
              >
                Remove
              </button>
              <button className="ghost" onClick={() => setJumpPicked(null)}>Done</button>
            </>
          ) : (
            <>
              <span className="muted">
                Drag the round end of a snake or ladder to move it. Tap one to remove it.
              </span>
              <button className="ghost" onClick={() => { setJumpNote(null); setAdding({ from: null }); }}>
                + Add a snake or ladder
              </button>
            </>
          )}
          {jumpNote && !jumpDrag && <span className="error">{jumpNote}</span>}
        </div>
      )}

      {/* The way back to an empty board, and the only control down here.
       *
       * Below the board rather than in the strip above it, and alone. Every
       * other control on this screen adds something; this one throws away an
       * evening. Put among them it would sit under a cursor already moving
       * between deals, which is the one place a hundred-square undo should
       * never be. The dialog asks for the game's name either way -- this is
       * about not reaching it by accident in the first place.
       *
       * Hidden on an empty board, where it has nothing to do and would only be
       * a red button to misread. */}
      <div
        ref={drag.ref}
        className={[
          'builder',
          held || moving ? 'is-holding' : '',
          drag.enabled ? 'can-drag' : '',
          drag.dragging ? 'is-dragging' : '',
        ].filter(Boolean).join(' ')}
      >
        {/* The tile under the pointer while it is dragged. In the body, so
            nothing on the page can shift what `fixed` is fixed to, and moved
            by the hook directly rather than through a render. */}
        {drag.dragging && createPortal(
          <div
            className="drag-ghost"
            ref={drag.ghostRef}
            aria-hidden="true"
            style={{ transform: `translate(${drag.dragging.x}px, ${drag.dragging.y}px)` }}
          >
            <TileIcon slug={drag.dragging.tile.icon} fallback={null} />
            <span>{drag.dragging.tile.name}</span>
          </div>,
          document.body
        )}
        {/* A snakes board's player view is the player's own board, so it
            shows exactly what a team will: the artwork along the path with
            the snakes and ladders drawn over it. A click still picks the
            square; the arrow keys belong to the names view. */}
        {snakes && playerView ? (
          <SnakesBoard
            tiles={tiles}
            teams={[]}
            myTeamId={null}
            jumps={boardJumps}
            shown={{}}
            selected={adding?.from ?? (at ? toPosition(at.row, at.col) : null)}
            onSelect={(n) => {
              if (adding) { addAt(n); return; }
              setJumpPicked(null);
              const square = fromPosition(n);
              pick(square.row, square.col, 'pointer');
            }}
            showStart={false}
            edit={jumpGrips}
          />
        ) : regions ? (
          <RegionBuilderMap
            tiles={tiles}
            at={at}
            onPick={(row, col) => pick(row, col, 'pointer')}
            onClose={closeSquare}
            hand={held ? { kind: 'held', name: held.name }
              : moving ? { kind: 'moving', name: byPosition.get(toPosition(moving.row, moving.col))?.name ?? 'the task' }
                : null}
            live={live}
          />
        ) : (
          <BuilderGrid
            size={size}
            tiles={byPosition}
            snakes={snakes}
            jumpStarts={jumpStarts}
            territory={territory}
            homeSquares={homeSquares}
            regions={regions}
            live={live}
            playerView={playerView}
            at={at}
            onPick={pick}
          />
        )}

        <div className="builder-panel" ref={panelRef}>
          {/* Shown in every state of the panel, because the catalogue is what
              all three of them are about. A missing function is named for what
              it almost always is — the migration has not been pushed yet —
              since the raw PostgREST wording sends you looking for a cache
              problem that is not there. */}
          {libraryError && (
            <p className="error">
              The catalogue could not be loaded, so there is nothing to pick
              from. Squares can still be typed in one at a time.
              {libraryError.includes('admin_list_library') && (
                <> This usually means the tile-library migration has not reached
                  the database yet.</>
              )}
              <br />
              <span className="muted">{libraryError}</span>
            </p>
          )}

          {held ? (
            /* The panel has one job at a time. While a tile is held it is not
               about a square -- there is no selected square to be about -- so
               it is about the hand: what is in it, and how to change it. */
            <>
              <div className="row builder-head">
                <h3>In hand</h3>
                <button className="ghost" onClick={() => setHeld(null)}>Put it down</button>
              </div>
              <div className="builder-current">
                <div className="builder-current-tile">
                  <TileIcon slug={held.icon} fallback={null} />
                  <div>
                    <b>{held.name}</b>
                    <span className="muted">{ruleSummary(held)}</span>
                  </div>
                </div>
                <p className="muted">
                  {regions
                    ? 'Open a region on the map and press its “Put … here” card.'
                    : 'Click squares on the board to fill them. A square a team has locked in is left alone.'}
                </p>
              </div>

              <LibrarySearch
                query={query} setQuery={setQuery}
                count={matches.length} total={library.length}
              />
              <CatalogueList
                entries={matches}
                mode="hold"
                busy={busy}
                heldId={held.id}
                onHold={(entry) => setHeld(entry)}
              />
            </>
          ) : at && homeSquares.has(toPosition(at.row, at.col)) ? (
            <HomeSquarePanel
              label={squareLabel(at.row, at.col)}
              team={homeSquares.get(toPosition(at.row, at.col))}
              tile={live ? null : current}
              busy={busy}
              onClose={() => setAt(null)}
              onClear={() => { remember(at.row, at.col); onClearTile(at.row, at.col); }}
            />
          ) : at && jumpStarts.has(toPosition(at.row, at.col)) ? (
            /* A snake's head or a ladder's foot: nothing to build. Said here
               rather than refused, so pointing at one explains itself. */
            <JumpSquarePanel
              label={squareLabel(at.row, at.col)}
              n={toPosition(at.row, at.col)}
              to={jumpStarts.get(toPosition(at.row, at.col))}
              tile={live ? null : current}
              busy={busy}
              onClose={() => setAt(null)}
              onClear={() => { remember(at.row, at.col); onClearTile(at.row, at.col); }}
            />
          ) : editing ? (
            <>
              <h3>
                {editing.what === 'square'
                  ? `${squareLabel(at.row, at.col)} — ${current ? `edit this ${regions ? 'task' : 'square'}` : 'a one-off tile'}`
                  : editing.from ? `New tile, based on ${editing.from.name}` : 'New catalogue tile'}
              </h3>
              {/* Two situations now, and only one of them is a decision the
                  press makes: whether the catalogue gains an entry or keeps the
                  one it has. Said before the press rather than after it,
                  because "and it went in the catalogue" is a surprise worth
                  not having. */}
              {editing.what === 'square' && !clash && (
                <p className="muted">
                  {catalogued
                    ? <>Goes on this {regions ? 'task' : 'square'}. The catalogue already has <b>{catalogued.name}</b>,
                        so that entry is left exactly as it is.</>
                    : <>Goes on this {regions ? 'task' : 'square'}, and into the catalogue as a new entry
                        so a later board can deal it.</>}
                </p>
              )}
              {editing.what === 'library' && (
                <p className="muted">
                  {editing.from
                    ? <>Saving adds a second entry — <b>{editing.from.name}</b> stays
                        exactly as it is.</>
                    : <>A new entry in the catalogue.</>}
                  {at && <> It goes onto <b>{squareLabel(at.row, at.col)}</b> as well.</>}
                </p>
              )}
              <TileForm
                draft={editing.draft}
                onChange={(draft) => setEditing({ ...editing, draft })}
                at={editing.what === 'square' ? squareLabel(at.row, at.col) : 'This tile'}
                busy={busy}
                saveLabel={
                  editing.what === 'square' ? (regions ? 'Save task' : 'Save square')
                    : at ? `Save and place on ${squareLabel(at.row, at.col)}`
                      : 'Save to catalogue'
                }
                onSave={editing.what === 'square' ? saveSquare : () => saveLibrary()}
                onCancel={() => setEditing(null)}
                extraErrors={clashMessage ? [clashMessage] : []}
                showDropFrom
                extraActions={editing.from ? (
                  <>
                    {/* The way back to editing in place. Kept because the
                        entries imported from old boards carry the wording of a
                        hurried spreadsheet, and a catalogue you can only ever
                        add to is one that fills up with near-duplicates. */}
                    <button
                      className="ghost"
                      disabled={busy}
                      onClick={() => saveLibrary(editing.from.id)}
                    >
                      Update {editing.from.name} instead
                    </button>
                    {/* Deleting used to sit on the catalogue row, in the very
                        position that holds Edit once a square is selected. Here
                        the entry it removes is named above and spelled out in
                        front of you, and the console's confirm dialog still
                        asks before anything goes. */}
                    {/* Only an admin curates the shared catalogue, so a
                        moderator is handed no onDeleteLibraryTile at all. */}
                    {onDeleteLibraryTile ? (
                      <button
                        className="ghost danger"
                        disabled={busy}
                        onClick={async () => {
                          if (await onDeleteLibraryTile(editing.from)) setEditing(null);
                        }}
                      >
                        Delete from the catalogue
                      </button>
                    ) : null}
                  </>
                ) : null}
              />
            </>
          ) : at && playerView ? (
            // Keyed per square AND per tile, so moving to another square starts
            // a fresh test session rather than inheriting the last one. Without
            // it React reuses this instance and the simulated row it is holding
            // — which showed H1 a set belonging to the tile tested before it.
            // Editing the tile in place counts as a new session too: the drops
            // may be different ones.
            <PlayerSquarePreview
              key={`${at.row}-${at.col}-${current?.id ?? 'empty'}`}
              at={at}
              label={squareLabel(at.row, at.col)}
              tile={current}
              onClose={() => setAt(null)}
            />
          ) : at ? (
            <>
              <div className="row builder-head">
                <h3>{squareLabel(at.row, at.col)}</h3>
                <button className="ghost" onClick={() => setAt(null)}>Done</button>
              </div>

              {current ? (
                <div className="builder-current">
                  <div className="builder-current-tile">
                    <TileIcon slug={current.icon} fallback={null} />
                    <div>
                      <b>{current.name}</b>
                      <span className="muted">{ruleSummary(current)}</span>
                      {!current.library_id && (
                        <span className="muted">Typed onto this board only.</span>
                      )}
                    </div>
                  </div>

                  {/* The one thing this square cannot do, said before the
                      buttons rather than after a refused save. Both kinds of
                      claim count: a fired one means a team has already played
                      this square, and rewriting it would rewrite what they
                      played. */}
                  {live && current.claimed && (
                    <p className="muted">
                      A team has locked this square in, so it cannot be changed
                      while the game runs. Release the claim under Run if
                      it really has to move.
                    </p>
                  )}

                  <div className="row">
                    <button
                      className="ghost"
                      disabled={live && current.claimed}
                      onClick={() => setEditing({
                        what: 'square',
                        id: current.library_id,
                        was: current.name,
                        draft: draftFromRow(current),
                      })}
                    >
                      Edit
                    </button>
                    {/* Emptying a square is refused for the whole of a live
                        game, claimed or not: `start_game` requires exactly
                        grid_size² tiles, so a hole in a running board is a
                        square the grid draws and nobody can ever claim. */}
                    {!live && (
                      <button
                        className="ghost danger"
                        disabled={busy}
                        onClick={() => { remember(at.row, at.col); onClearTile(at.row, at.col); }}
                      >
                        {regions ? 'Remove task' : 'Clear square'}
                      </button>
                    )}
                    {/* Dragging's other half, for a keyboard or a phone. */}
                    {canMove && (
                      <button
                        className="ghost"
                        disabled={busy}
                        onClick={() => { setHeld(null); setMoving({ row: at.row, col: at.col }); }}
                      >
                        {regions ? 'Move to another region' : 'Move to another square'}
                      </button>
                    )}
                  </div>
                  {canMove && !regions && (
                    <p className="muted">
                      Or drag it on the board: dropped on another tile, the two
                      swap places.
                    </p>
                  )}
                  {!(live && current.claimed) && (
                    <p className="muted">Or pick a replacement below.</p>
                  )}
                </div>
              ) : (
                <p className="muted">
                  {regions ? 'A new task. Pick it from the catalogue below.' : 'Empty. Pick a tile for it.'}
                </p>
              )}

              {!(live && current?.claimed) && (
                <>
                  <LibrarySearch
                    query={query} setQuery={setQuery}
                    count={matches.length} total={library.length}
                  />
                  <CatalogueList
                    entries={matches}
                    mode="place"
                    at={squareLabel(at.row, at.col)}
                    busy={busy}
                    placedAt={placedAt}
                    onPlace={place}
                    onEdit={(entry) => setEditing({
                      what: 'library', id: null, from: entry, draft: draftFromRow(entry),
                    })}
                  />
                </>
              )}

              <button
                className="ghost"
                hidden={live && current?.claimed}
                onClick={() => setEditing({
                  what: 'square', id: null, was: '', draft: newDraft(),
                })}
              >
                Type a one-off tile instead
              </button>
            </>
          ) : (
            <>
              <h3>The catalogue</h3>
              <p className="muted">
                {live
                  ? (regions
                    ? 'Open a task on the map to fix it. Adding, removing and loading a '
                      + 'whole board are for before the game starts.'
                    : 'Pick a square to fix it. Dealing, clearing and loading a '
                      + 'whole board are for before the game starts.')
                  : library.length === 0
                    ? 'Empty so far. Load a saved board above, or add tiles one at a time.'
                    : `${library.length} task${library.length === 1 ? '' : 's'}, most-used first.`}
              </p>

              {/* Back beside the catalogue, where it was always about to be.
                  It writes a tile with no square in mind yet -- nothing to do
                  with the board, which is what the strip above the grid is
                  for, and everything to do with the list underneath it. */}
              <div className="row">
                <button
                  className="ghost"
                  disabled={Boolean(libraryError)}
                  onClick={() => setEditing({
                    what: 'library', id: null, draft: newDraft(),
                  })}
                >
                  New tile
                </button>
              </div>

              {library.length > 0 && (
                <>
                  <LibrarySearch
                    query={query} setQuery={setQuery}
                    count={matches.length} total={library.length}
                  />
                  <CatalogueList
                    entries={matches}
                    mode="browse"
                    busy={busy}
                    onEdit={(entry) => setEditing({
                      what: 'library', id: null, from: entry, draft: draftFromRow(entry),
                    })}
                  />
                </>
              )}
            </>
          )}
        </div>
      </div>

      {!live && tiles.length > 0 && (
        <div className="row builder-clear">
          <button
            className="ghost danger"
            disabled={busy}
            onClick={() => { setUndo(null); onClearBoard(); }}
          >
            Remove all {tiles.length} {regions ? 'task' : 'tile'}{tiles.length === 1 ? '' : 's'}
          </button>
        </div>
      )}
    </section>
  );
}

/**
 * What this square becomes once a team locks it in — the same card and the
 * same working "?" info panel as Active tiles, so a description or a price
 * list can be checked here rather than found missing mid-event.
 *
 * Read-only on purpose: player view is a check, not an editing mode, so no
 * Edit or Clear button rides along with it. `TileInfo` already renders
 * nothing for a tile with no small print and no priced drops — the same
 * absence a player would see — so this needs no extra case for that.
 */
function PlayerSquarePreview({ at, tile, onClose, label = coordLabel(at.row, at.col) }) {

  // The test session lives here rather than inside the uploader, because a
  // player's card, "?" panel and picker are all drawn from ONE `tiles_for_me`
  // row and move together as evidence lands. Holding the simulated row at the
  // level all three can see is what reproduces that: tick a drop off in the
  // panel and it closes in the picker, because they are the same object.
  const [session, setSession] = useState(null);

  // The id check is a belt beside the braces. The `key` on this component is
  // what actually starts a fresh session per square; this makes a stale one
  // harmless rather than wrong, because the failure it guards against is
  // silent and convincing — a real drop list, correctly drawn, belonging to
  // the wrong tile.
  const shown = session?.state?.id === tile?.id ? session.state : tile;

  return (
    <>
      <div className="row builder-head">
        <h3>{label}</h3>
        <button className="ghost" onClick={onClose}>Done</button>
      </div>
      {tile ? (
        <article className="slot filled">
          <div className="slot-art">
            <TileIcon
              slug={tile.icon}
              standIn
              fallback={<span className="slot-art-coord">{label}</span>}
            />
          </div>
          <div className="slot-head">
            <strong>{tile.name}</strong>
            {/* The simulated row, so the price list fills in its ticks and its
                per-set counters as the test session goes on — the same panel
                the player would be reading at that point in the tile. */}
            <TileInfo tile={shown} />
            <span className="coord">{label}</span>
          </div>
          <EvidencePreview key={tile.id} tile={tile} shown={shown} onSession={setSession} />
        </article>
      ) : (
        <p className="muted">Empty. A player sees nothing here yet.</p>
      )}
    </>
  );
}

/**
 * The one part of submitting evidence that differs from tile to tile: what a
 * screenshot has to say beyond itself. `EvidenceUploader` asks this only once
 * a file is staged, which a preview with nothing to upload never reaches — so
 * this shows the same control up front instead, disabled, for reading rather
 * than for use.
 *
 * A plain screenshot tile — no options, not priced by value — asks nothing
 * beyond the image, so there is no control to show and this renders nothing,
 * the same way the real uploader's per-file picker never appears for one.
 *
 * Grouped through the same `tileGroups` the live picker and the "?" panel
 * both use, so a set tile's dropdown here has exactly the optgroups a player
 * would get — nothing here is a second copy of that logic to drift from it.
 *
 * Open, not disabled: a disabled `<select>` cannot be opened at all in most
 * browsers, which hides the very thing this exists to show — whether the
 * full list of options is actually in there. So it is a real, pickable
 * control with nowhere to send what gets picked; there is no submit button
 * beside it and the choice lives only in this component's own state, gone
 * the moment a different square is selected.
 */
function EvidencePreview({ tile, shown = tile, onSession }) {
  const options = tile.options ?? [];
  const rule = tile.completion ?? 'points';
  const isSet = rule === 'one_set' || rule === 'each_set';
  const isValue = rule === 'value';
  const [value, setValue] = useState('');
  const [picks, setPicks] = useState([]);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // A plain screenshot tile has nothing to pick, but it can still be tested —
  // "does five screenshots finish it" is a real question with a real answer,
  // and it is the one shape where the target and the count are the same
  // number, which is exactly where an off-by-one hides.
  const picksNothing = !isValue && options.length === 0;

  const label = (id) => options.find((o) => o.id === id)?.label ?? 'Screenshot';

  /**
   * Submit one more screenshot and see what it did.
   *
   * The whole session is replayed server-side on every press rather than kept
   * open between them. A claim that stayed alive across presses would be a
   * real row on a real board waiting for someone to close the browser on it;
   * this way each press is its own transaction, rolled back before it returns,
   * and the tester holds the only state there is — the list of what has been
   * submitted so far.
   */
  async function submit(pick) {
    const next = [...picks, pick];
    setPicks(next);
    setBusy(true);
    setError(null);
    try {
      const server = await adminTestTile(tile.id, next.map((p) => ({
        ...(p.optionId ? { option_id: p.optionId } : {}),
        ...(p.amount ? { amount: p.amount } : {}),
      })));
      const client = replayTile(tile, next);
      setResult({ server, client });
      // Hand the simulated row up, so the "?" panel beside the tile's name
      // shows what the player would be reading at this point in the session.
      onSession?.(client);
      // A drop that has just closed cannot stay selected: the real picker
      // would have disabled it, and leaving it there invites a second press
      // that only earns a refusal.
      if (pick.optionId && unavailableSetOptionIds(client.state).has(pick.optionId)) {
        setValue('');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  // Matching EvidenceUploader's own rule for when a price is worth printing,
  // since the whole purpose of this preview is to show what the player sees:
  // set rules never price, and a points_per_set tile prices in ones, where
  // thirty-odd "— 1 pts" would be noise standing in for information.
  // The same judgement the real picker makes, through the same function: a
  // price is printed only where the tile's prices differ from one another.
  const priced = tileShowsPrices(tile);

  // What the real picker would refuse by now, asked of the SIMULATED row and
  // through the same two functions EvidenceUploader asks. This preview used to
  // offer every drop unconditionally, which made it more permissive than the
  // interface it was previewing: on H2 you could pick a third Bandos hilt into
  // a General Graardor that was already finished, and watch the tile not move.
  // The player's own card has never allowed that.
  const spent = unavailableSetOptionIds(shown);
  const doneGroups = completedEachSetGroupNames(shown);

  const rows = (o) => (
    <option key={o.id} value={o.id} disabled={spent.has(o.id)}>
      {o.label}{!isSet && priced ? ` — ${pointsLabel(o.points)}` : ''}
      {spent.has(o.id) ? ' ✓' : ''}
    </option>
  );
  const groups = tileGroups(shown.options ?? options);

  return (
    <div className="evidence">
      <p className="evidence-count muted">
        {picksNothing
          ? 'This tile asks for nothing but the screenshot. Submit a few and watch it.'
          : 'Pick a drop and submit it, as a player would. Nothing here is saved.'}
      </p>
      {isValue && (
        /* Text, decimal comma allowed, exactly as the player's own box takes
           it -- a tester that would not accept 0,5 could not rehearse the
           submission a player is most likely to get wrong. */
        <input
          type="text"
          inputMode="decimal"
          placeholder="Worth, in millions"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      )}
      {/* A plain screenshot tile has no control here, exactly as the real
          uploader shows none — but it still gets the tester below, since
          "how many screenshots finish this" is a question worth asking. */}
      {!isValue && !picksNothing && (
        <select value={value} onChange={(e) => setValue(e.target.value)}>
          <option value="">Which drop?</option>
          {/* A finished set collapses to one disabled line, exactly as the
              real picker collapses it — the drops inside it are not choices
              any more, and listing them greyed out just makes the list long. */}
          {groups.some((g) => g.named)
            ? groups.map((g) => (
                doneGroups.has(g.name)
                  ? <option key={g.name} disabled>{g.name} — ✓ Done</option>
                  : <optgroup key={g.name} label={g.name}>{g.options.map(rows)}</optgroup>
              ))
            : (shown.options ?? options).map(rows)}
        </select>
      )}

      <TileTester
        picks={picks}
        onSubmit={() => {
          if (isValue) {
            // Into tenths here, so every pick in the list is already in the
            // units admin_test_tile() and replayTile() read.
            const tenths = millionsToTenths(value);
            if (tenths !== null) { submit({ amount: tenths }); setValue(''); }
          } else if (picksNothing) {
            submit({});
          } else if (value) {
            submit({ optionId: value });
          }
        }}
        canSubmit={picksNothing
          || (isValue ? millionsToTenths(value) !== null : Boolean(value))}
        label={label}
        busy={busy}
        result={result}
        error={error}
        onReset={() => {
          setPicks([]); setResult(null); setError(null); setValue('');
          onSession?.(null);
        }}
      />
    </div>
  );
}

/**
 * Playing the tile, one screenshot at a time.
 *
 * A tile's rule only says what it means once evidence starts arriving, and the
 * only way to find out used to be to put the square in front of a team — by
 * which point the board is locked.
 *
 * It reads as a play session rather than as a test harness on purpose. The
 * first cut staged a batch and checked it in one go, which answered the
 * question but asked the reader to think in lists: pick, Add, pick, Add, Test.
 * A player does not experience a tile that way. They submit one thing, see the
 * counter move, and submit the next — and the thing worth checking is exactly
 * that experience, including which submission is the one that fires the shot
 * and what the refusal says when a drop has run out.
 *
 * TWO ANSWERS, DELIBERATELY. `admin_test_tile` replays the session through the
 * real `claim_is_complete()` in a transaction it rolls back; `replayTile` runs
 * the same list through `tileProgress.js`. The database is the authority — but
 * the browser's copy of the rules is what draws the player's counter and
 * decides when their button says "Submit & fire", and the two drifting apart
 * is the failure this repo has been one careless edit away from since 0049.
 * When they disagree, that is the headline and nothing else matters.
 */
function TileTester({ picks, onSubmit, canSubmit, label, busy, result, error, onReset }) {
  const server = result?.server;
  const done = Boolean(server?.complete);
  const agree = result && server.complete === result.client.complete;

  // What the last press did — the only part of the answer that is news. The
  // rest of the history is on the list below it.
  const last = server?.steps?.[server.steps.length - 1];

  // The counter in the player's own words, from the player's own module, so
  // this cannot read differently from the card it is predicting.
  const progress = result?.client.progress;

  return (
    <div className="tile-tester">
      <div className="row">
        <button type="button" onClick={onSubmit} disabled={!canSubmit || busy || done}>
          {busy ? 'Submitting…' : 'Test submit'}
        </button>
        {picks.length > 0 && (
          <button type="button" className="ghost" onClick={onReset} disabled={busy}>
            Start over
          </button>
        )}
        {picks.length > 0 && (
          <span className="muted">{picks.length} submitted</span>
        )}
      </div>

      {error && <p className="error">{error}</p>}
      {server?.error && (
        <p className="error">The database could not run the test: {server.error}</p>
      )}

      {result && !server.error && (
        <div className="tile-tester-result">
          {/* The card's own counter line, drawn the way the card draws it. */}
          {progress && (
            <p className="evidence-count">
              {progress.unit}{' '}
              <strong className={progress.done ? 'met' : ''}>
                {progress.have} / {progress.need}{progress.suffix ?? ''}
              </strong>
            </p>
          )}

          {last?.refused ? (
            <p className="error">Refused: {last.refused}</p>
          ) : done && last?.n === server.completed_at_step ? (
            // The press that fired it. Said in the words the player's own
            // confirmation uses, since that is the moment being rehearsed.
            <p className="met"><strong>Submit &amp; fire</strong> — that shot goes off.</p>
          ) : (
            <p className="muted">
              Accepted{last && last.awarded > 0
                ? ` — worth ${server.rule === 'value'
                    ? `${millionsLabel(last.awarded)}m`
                    : `${last.awarded} pt${last.awarded === 1 ? '' : 's'}`}`
                : ''}.
            </p>
          )}

          {done && (
            <p className="muted">
              Fired on submission {server.completed_at_step} of {picks.length}
              {server.accepted < picks.length
                && ` · ${picks.length - server.accepted} turned away`}
              . Start over to try another route.
            </p>
          )}

          {!agree && (
            // The whole reason both answers are computed. If this ever shows,
            // tileProgress.js and claim_is_complete() have parted company and
            // the player's card is lying to them in one direction or the other.
            <p className="error">
              The browser disagrees with the database: it makes this{' '}
              {result.client.complete ? 'finished' : 'unfinished'}. The card
              would mislead the player — one of the two rule copies needs fixing.
            </p>
          )}

          {picks.length > 0 && (
            <ol className="tile-tester-picks">
              {picks.map((p, i) => {
                const step = server.steps?.[i];
                return (
                  <li key={i} className={step?.refused ? 'refused' : undefined}>
                    <span>{p.amount ? `${millionsLabel(p.amount)}m` : label(p.optionId)}</span>
                    {step?.refused
                      ? <em className="muted">turned away</em>
                      : step?.n === server.completed_at_step
                        ? <em className="met">fired</em>
                        : null}
                  </li>
                );
              })}
            </ol>
          )}

          <p className="muted">Nothing was saved: no claim, no evidence, no shot.</p>
        </div>
      )}
    </div>
  );
}

/**
 * The catalogue, as rows you press.
 *
 * One component for both of the panel's lists, because they were two copies of
 * the same markup doing opposite things. With a square selected a press PLACED
 * the tile; with no square selected the identical-looking press opened an
 * editor -- and the button beside it swapped between Edit and Delete in the
 * same position, so the one press that cannot be taken back sat exactly where a
 * harmless one had been a moment earlier. Nothing on the row said which list
 * you were looking at: the only cue was a gold ring on a grid that may well
 * have been scrolled off screen.
 *
 * So the mode is a prop, it is said in words above the list, and the second
 * button exists in `place` mode only. Browsing has no secondary button at all
 * -- deleting moved into the form, where the entry it would remove is on screen
 * to be read first. That is what makes the swap impossible rather than merely
 * unlikely: the position that holds Edit while placing holds nothing while
 * browsing.
 *
 * Three modes now rather than two, and the third arrived without argument --
 * which is the point of having done it this way. A list whose meaning is a
 * stated prop can grow a meaning; two hard-coded copies could only have grown
 * a third copy.
 */
function CatalogueList({
  entries, mode, busy, placedAt, onPlace, onEdit, onHold, at, heldId,
}) {
  const placing = mode === 'place';
  const holding = mode === 'hold';

  const caption = placing
    ? <>Click a tile to put it on <b>{at}</b>.</>
    : holding
      ? <>Click a tile to hold that one instead.</>
      : <>Click a tile to edit a copy of it. The original stays as it is.</>;

  const activate = (entry) => (
    placing ? onPlace(entry) : holding ? onHold(entry) : onEdit(entry)
  );

  return (
    <>
      {/* What a press will do, said where the press is. The panel's heading
          names the square; this names the consequence, which is the half that
          was only ever implied by which state the panel happened to be in. */}
      <p className="muted library-caption">{caption}</p>

      <ul className="library-list">
        {entries.map((entry) => {
          // Where this task already is, if it is -- said, not enforced.
          //
          // Putting one tile on several squares is deliberate: a slayer tile
          // spread across ten of them, or a placeholder standing in while the
          // board is still being decided. So this reports and gets out of the
          // way. The one place duplicates are refused is the shuffle, which
          // excludes every name the board already holds -- a deal that repeated
          // itself would be filling a board by accident rather than by choice.
          //
          // Only while placing: browsing the catalogue with no square selected,
          // "on B4" is about a board the reader is not currently pointing at.
          const already = placing ? placedAt?.get(nameKey(entry.name)) : null;

          return (
            <li key={entry.id}>
              <button
                // The one in your hand, marked: with no selected square and no
                // form open, this row is the only thing on screen that says
                // which tile the next click will lay down.
                className={`library-pick${holding && entry.id === heldId ? ' on' : ''}`}
                // Browsing and holding open or swap and write nothing, so a
                // refresh in flight is no reason to refuse them. Placing is a
                // write.
                disabled={placing && busy}
                title={already ? `Already on ${already}` : undefined}
                onClick={() => activate(entry)}
              >
                <TileIcon slug={entry.icon} fallback={null} />
                <span className="library-text">
                  {/* The use count used to sit here. It is the least useful
                      thing on the row and it was taking its width from the
                      name, which is the whole reason you are reading the row
                      at all. */}
                  <span className="library-name">{entry.name}</span>
                  <span className="library-rule muted">
                    {ruleSummary(entry)}
                    {already && <span className="library-placed"> · on {already}</span>}
                  </span>
                </span>
              </button>
              {placing && (
                <button
                  className="ghost library-edit"
                  onClick={() => onEdit(entry)}
                  aria-label={`Edit ${entry.name}`}
                >
                  Edit
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function LibrarySearch({ query, setQuery, count, total }) {
  return (
    <div className="library-search">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search the catalogue"
      />
      {count !== total && <span className="muted">{count} of {total}</span>}
    </div>
  );
}

/**
 * The board, as something to point at.
 *
 * Deliberately not TileBoard: that one is for proofreading a finished board and
 * sizes a square to fit a hundred of them on a page. Here a square is a target,
 * so it is a real button with a pressed state, and an empty one reads as an
 * invitation rather than as the error TileBoard correctly calls it.
 */
/** A snake's head or a ladder's foot, picked on a snakes board. */
function JumpSquarePanel({ label, n, to, tile, busy, onClose, onClear }) {
  return (
    <>
      <div className="row builder-head">
        <h3>{label}</h3>
        <button className="ghost" onClick={onClose}>Done</button>
      </div>
      <p className="muted">
        {to > n
          ? <>🪜 The bottom of a ladder, up to tile {to}.</>
          : <>🐍 A snake’s head, down to tile {to}.</>}
        {' '}A team that lands here moves on at once, so this square needs no
        task. Snakes and ladders are moved in their own panel above.
      </p>
      {tile && (
        <div className="builder-current">
          <p className="muted">
            <b>{tile.name}</b> is still on this square and will never be played.
          </p>
          <button className="ghost danger" disabled={busy} onClick={onClear}>
            Clear square
          </button>
        </div>
      )}
    </>
  );
}

/** A team's home, picked on a territory board. */
function HomeSquarePanel({ label, team, tile, busy, onClose, onClear }) {
  return (
    <>
      <div className="row builder-head">
        <h3>{label}</h3>
        <button className="ghost" onClick={onClose}>Done</button>
      </div>
      <p className="muted">
        🏠 {team ? <>Home of <b>{team}</b>.</> : 'A team’s home.'} A team holds its home
        from the start and it can never be taken, so this place needs no task.
      </p>
      {tile && (
        <div className="builder-current">
          <p className="muted">
            <b>{tile.name}</b> is still on this place and will never be played.
          </p>
          <button className="ghost danger" disabled={busy} onClick={onClear}>
            Clear place
          </button>
        </div>
      )}
    </>
  );
}

// Alternate shading per region on a territory card, so where one region ends
// and the next begins reads at a glance.
const REGION_SHADE = new Map(REGIONS.map((r, i) => [r.key, i % 2 ? 'b' : 'a']));
const REGION_NAME = new Map(REGIONS.map((r) => [r.key, r.name]));
// The cell caption on a region card has the width of one square, so the long
// names are cut to the word players use anyway. The full name is in the
// tooltip and the panel.
const REGION_SHORT = new Map(REGIONS.map((r) => [r.key, {
  fremennik: 'Fremennik', desert: 'Desert', kourend: 'Kourend',
}[r.key] ?? r.name]));

/**
 * A Region Bingo square by its region and its place among that region's
 * tasks, as the map's cards count them: "Misthalin, task 3", or "Misthalin,
 * new task" for the square the next one goes on. The coordinate means nothing
 * to anyone here -- players see the regions on a map, never squares -- so it
 * is only the last resort, for a square in no region. Without `tiles`, the
 * place in the region's block.
 */
function regionSquareLabel(position, tiles = null) {
  const key = regionAt(position);
  if (!key) {
    const { row, col } = fromPosition(position);
    return `${coordLabel(row, col)} (no region)`;
  }
  if (!tiles) return `${REGION_NAME.get(key)} ${((position - 1) % PER_REGION) + 1}`;
  const i = tilesIn(tiles, key).findIndex((t) => t.position === position);
  return i < 0 ? `${REGION_NAME.get(key)}, new task` : `${REGION_NAME.get(key)}, task ${i + 1}`;
}

function BuilderGrid({
  size = GRID, tiles, at, onPick, playerView = false, live = false,
  snakes = false, jumpStarts = new Map(), territory = false, homeSquares = new Map(),
  regions = false,
}) {
  const gridRef = useRef(null);
  // Which cell the Tab key lands on — a roving tabindex, so the board is one
  // stop on the way through the page rather than a hundred. Without it,
  // reaching the panel beside the board means pressing Tab a hundred times.
  const [focusPos, setFocusPos] = useState(1);

  // Follows a square chosen any other way — a click, or the auto-advance to
  // the next empty square after a placement — so the keyboard picks up from
  // wherever the board actually is rather than from where it last was.
  useEffect(() => {
    if (at) setFocusPos(toPosition(at.row, at.col));
  }, [at]);

  /**
   * Arrows move, Home/End jump to the ends of a row.
   *
   * Selecting as it moves, rather than only on Enter: the panel beside the
   * board is what a square means, and a selection that lagged behind the
   * focus ring would leave the two describing different squares. Enter and
   * Space still work — they are a button's own, and land on the square the
   * ring is already on.
   *
   * Focus is moved after the state, since the cell being focused only becomes
   * tabbable once `focusPos` has been through a render.
   */
  function onKeyDown(e) {
    const moves = {
      ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
    };
    // On a snakes board the squares are drawn along the path, so the arrows
    // move on screen and the square under them is looked up afterwards.
    const from = snakes ? tileCell(focusPos) : fromPosition(focusPos);
    let row = from.row;
    let col = from.col;

    if (moves[e.key]) {
      row += moves[e.key][0];
      col += moves[e.key][1];
    } else if (e.key === 'Home') {
      col = 1;
    } else if (e.key === 'End') {
      col = size;
    } else {
      return;
    }

    // Clamped rather than wrapped. Wrapping off the end of row 3 into row 4
    // reads as a jump on a grid whose whole point is that position means
    // something.
    row = Math.min(size, Math.max(1, row));
    col = Math.min(size, Math.max(1, col));
    e.preventDefault();

    const position = snakes ? boardOrder()[(row - 1) * size + col - 1] : toPosition(row, col);
    if (position === focusPos) return;
    setFocusPos(position);
    const square = fromPosition(position);
    onPick(square.row, square.col, 'keyboard');
    requestAnimationFrame(() => {
      gridRef.current?.querySelector(`[data-pos="${position}"]`)?.focus();
    });
  }

  return (
    <div className="tile-board-wrap">
      <div
        className={['tile-board builder-board', snakes && 'snakes-path', size !== GRID && 'small-card',
          size > 5 && 'many'].filter(Boolean).join(' ')}
        ref={gridRef}
        onKeyDown={onKeyDown}
        style={{ '--cols': size }}
      >
        {snakes && boardOrder().map((position) => {
          const { row, col } = fromPosition(position);
          const tile = tiles.get(position);
          const here = at && at.row === row && at.col === col;
          const to = jumpStarts.get(position);
          const jump = to != null;
          return (
            <button
              key={position}
              type="button"
              data-pos={position}
              tabIndex={position === focusPos ? 0 : -1}
              className={[
                'tile-cell builder-cell',
                tile || jump ? '' : 'empty',
                jump ? (to > position ? 'jump-start ladder-foot' : 'jump-start snake-head') : '',
                here ? 'on' : '',
                playerView ? 'as-player' : '',
                live && tile?.claimed ? 'claimed' : '',
              ].filter(Boolean).join(' ')}
              onClick={() => onPick(row, col, 'pointer')}
              title={jump
                ? `Tile ${position} — ${to > position ? 'ladder up' : 'snake down'} to ${to}, no task needed`
                : live && tile?.claimed
                  ? `${tile.name} — a team has played this square`
                  : tile ? tile.name : `Tile ${position} — empty`}
            >
              {!playerView && <b>{position}</b>}
              {jump ? (
                <span className="jump-start-what">
                  {to > position ? '🪜' : '🐍'} {to}
                </span>
              ) : (
                <>
                  {playerView
                    ? <TileIcon slug={tile?.icon} standIn={Boolean(tile)} fallback={null} />
                    : tile?.icon && <TileIcon slug={tile.icon} fallback={null} />}
                  {!playerView && <span>{tile?.name ?? ''}</span>}
                </>
              )}
            </button>
          );
        })}
        {!snakes && <div className="corner" />}
        {!snakes && Array.from({ length: size }, (_, i) => (
          <div key={`h${i}`} className="axis">{colLetter(i + 1)}</div>
        ))}
        {!snakes && Array.from({ length: size }, (_, r) => {
          const row = r + 1;
          return [
            <div key={`a${row}`} className="axis">{row}</div>,
            ...Array.from({ length: size }, (_, c) => {
              const col = c + 1;
              const position = toPosition(row, col);
              const tile = tiles.get(position);
              const here = at && at.row === row && at.col === col;
              const place = territory ? placeAtPosition(position) : null;
              const home = homeSquares.get(position);
              const isHome = home !== undefined;
              // Region Bingo: the region this square belongs to, or none for
              // the last square, which is drawn as not in use.
              const region = regions ? regionAt(position) : null;
              const unused = regions && !region;
              const where = place ? `${place.name} (${REGION_NAME.get(place.region)})`
                : region ? regionSquareLabel(position)
                  : coordLabel(row, col);
              return (
                <button
                  key={`${row}-${col}`}
                  type="button"
                  data-pos={position}
                  tabIndex={position === focusPos ? 0 : -1}
                  className={[
                    'tile-cell builder-cell',
                    tile || isHome || unused ? '' : 'empty',
                    place ? `territory-cell region-${REGION_SHADE.get(place.region)}` : '',
                    region ? `territory-cell regions-cell region-${REGION_SHADE.get(region)}` : '',
                    isHome ? 'jump-start home-square' : '',
                    unused ? 'jump-start regions-unused' : '',
                    here ? 'on' : '',
                    playerView ? 'as-player' : '',
                    // Only while a game is live, because before one starts
                    // every square is editable and a marked-up board would be
                    // ninety-nine squares of noise around nothing.
                    live && tile?.claimed ? 'claimed' : '',
                  ].filter(Boolean).join(' ')}
                  onClick={() => onPick(row, col, 'pointer')}
                  title={isHome
                    ? `${where} — ${home}'s home, no task needed`
                    : unused
                      ? `${where} — belongs to no region, so it stays empty${tile ? ` (${tile.name} is on it)` : ''}`
                      : live && tile?.claimed
                        ? `${tile.name} — locked in by a team`
                        : tile ? (place || region ? `${where}: ${tile.name}` : tile.name) : `${where} — empty`}
                >
                  {/* In the player view the artwork is the whole cell, the
                      way it is on the enemy board: no caption to read the
                      square by, which is the point of looking. `standIn` so a
                      square with no icon shows the same placeholder a team
                      would actually be given, rather than looking empty. */}
                  {!playerView && (
                    <b>{place ? place.name : region ? REGION_SHORT.get(region) : coordLabel(row, col)}</b>
                  )}
                  {isHome ? (
                    <span className="jump-start-what">🏠 Home</span>
                  ) : unused ? (
                    <span className="jump-start-what">Not used</span>
                  ) : (
                    <>
                      {playerView
                        ? <TileIcon slug={tile?.icon} standIn={Boolean(tile)} fallback={null} />
                        : tile?.icon && <TileIcon slug={tile.icon} fallback={null} />}
                      {!playerView && <span>{tile?.name ?? ''}</span>}
                    </>
                  )}
                </button>
              );
            }),
          ];
        })}
      </div>
    </div>
  );
}

/**
 * Dragging a tile from one square to another, on any of the builder's boards.
 *
 * Pointer events rather than the browser's own drag and drop, which does
 * nothing on a phone. The boards are left as they are: every square already
 * carries its number in `data-pos`, so the hook listens on the builder as a
 * whole, finds the square under the pointer, and marks the two squares
 * involved with classes of its own.
 *
 * A press only becomes a drag once it has moved a few pixels, so a click
 * still selects a square exactly as before. On a touch screen it takes a
 * short hold first; a finger that moves straight away is scrolling the page,
 * and is left to do that.
 *
 * Returns the ref for the builder, what is being dragged ({ tile, x, y } where
 * the drag began, for the ghost under the pointer) and the ghost's own ref.
 */
function useTileDrag({ attached, enabled, panelRef, tileAt, canDropOn, onDrop }) {
  const ref = useRef(null);
  const ghostRef = useRef(null);
  const [dragging, setDragging] = useState(null);
  // The latest of everything, so the listeners below are bound once rather
  // than on every render of a hundred-square board.
  const latest = useRef(null);
  latest.current = { enabled, tileAt, canDropOn, onDrop };

  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    let d = null;               // the press in progress
    let swallowClick = false;   // the click a finished drag would also fire

    const squareFrom = (el) => {
      const cell = el?.closest?.('[data-pos]');
      if (!cell || !root.contains(cell) || panelRef.current?.contains(cell)) return null;
      return cell;
    };
    const mark = (position, cls, on) => {
      root.querySelector(`[data-pos="${position}"]`)?.classList.toggle(cls, on);
    };
    const placeGhost = () => {
      if (ghostRef.current && d) {
        ghostRef.current.style.transform = `translate(${d.x}px, ${d.y}px)`;
      }
    };
    const setOver = (position) => {
      if (position === d.over) return;
      if (d.over != null) { mark(d.over, 'drag-over', false); mark(d.over, 'drag-no', false); }
      d.over = position;
      if (position != null && position !== d.from) {
        mark(position, latest.current.canDropOn(position) ? 'drag-over' : 'drag-no', true);
      }
    };

    function begin() {
      d.active = true;
      mark(d.from, 'drag-from', true);
      document.body.classList.add('dragging-tile');
      // Where the ghost starts; every move after this sets its transform
      // directly, which a re-render leaves alone since this value is unchanged.
      setDragging({ tile: d.tile, x: d.x, y: d.y });
    }

    function end() {
      if (!d) return;
      clearTimeout(d.timer);
      if (d.active) {
        mark(d.from, 'drag-from', false);
        setOver(null);
        document.body.classList.remove('dragging-tile');
        setDragging(null);
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('touchmove', onTouchMove);
      d = null;
    }

    function onDown(e) {
      const now = latest.current;
      if (!now.enabled || d || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const cell = squareFrom(e.target);
      if (!cell) return;
      const from = Number(cell.dataset.pos);
      const tile = now.tileAt(from);
      if (!tile) return;
      d = {
        id: e.pointerId, from, tile,
        x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY,
        active: false, over: null,
        ready: e.pointerType !== 'touch', timer: null,
      };
      if (!d.ready) {
        d.timer = setTimeout(() => {
          if (!d) return;
          d.ready = true;
          navigator.vibrate?.(15);
          begin();
        }, 350);
      }
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('keydown', onKey);
      // Not passive, so a drag on a touch screen can stop the page scrolling.
      window.addEventListener('touchmove', onTouchMove, { passive: false });
    }

    function onMove(e) {
      if (!d || e.pointerId !== d.id) return;
      d.x = e.clientX; d.y = e.clientY;
      if (!d.active) {
        const far = Math.hypot(d.x - d.x0, d.y - d.y0);
        // A finger that moves before the hold is up is scrolling.
        if (!d.ready) { if (far > 8) end(); return; }
        if (far < 6) return;
        begin();
      }
      placeGhost();
      const cell = squareFrom(document.elementFromPoint(d.x, d.y));
      setOver(cell ? Number(cell.dataset.pos) : null);
    }

    function onUp(e) {
      if (!d || e.pointerId !== d.id) return;
      const { active, from, over } = d;
      end();
      if (!active) return;
      // The press and release were a drag, not a click on the square.
      swallowClick = true;
      setTimeout(() => { swallowClick = false; }, 0);
      if (over != null && over !== from && latest.current.canDropOn(over)) {
        latest.current.onDrop(from, over);
      }
    }

    const onCancel = (e) => { if (d && e.pointerId === d.id) end(); };
    const onKey = (e) => { if (e.key === 'Escape' && d?.active) { e.stopPropagation(); end(); } };
    const onTouchMove = (e) => { if (d?.active) e.preventDefault(); };
    const onClick = (e) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.stopPropagation();
      e.preventDefault();
    };
    // The long press that starts a drag on a phone must not open the menu.
    const onContextMenu = (e) => { if (d) e.preventDefault(); };
    // A tile's artwork is an image, and the browser would start dragging the
    // picture itself -- and cancel this drag -- the moment it moved.
    const onNativeDrag = (e) => {
      if (latest.current.enabled && squareFrom(e.target)) e.preventDefault();
    };

    root.addEventListener('pointerdown', onDown);
    root.addEventListener('click', onClick, true);
    root.addEventListener('contextmenu', onContextMenu);
    root.addEventListener('dragstart', onNativeDrag);
    return () => {
      end();
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('click', onClick, true);
      root.removeEventListener('contextmenu', onContextMenu);
      root.removeEventListener('dragstart', onNativeDrag);
    };
  }, [attached, panelRef]);

  return { ref, ghostRef, dragging, enabled };
}
