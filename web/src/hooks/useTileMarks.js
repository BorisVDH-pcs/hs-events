import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGameServer } from '../lib/gameServer.js';
import { marksByTile } from '../lib/groupFun.js';

const POLL_MS = 30_000;
const NONE = new Map();

/**
 * Who on the team is on which tile (20261225100200_tile_marks.sql).
 *
 * A mark writes no event, so the list is read every half minute while the page
 * is in view, when it comes back into view, and when `feedKey` moves (a tile
 * was finished, which drops its marks).
 *
 * Returns { marks, toggle }: `marks` is a Map by tile id, and toggle(tileId,
 * on) throws what the server refused.
 */
export default function useTileMarks(gameId, active, feedKey) {
  const { tileMark, tileMarks } = useGameServer();
  const [rows, setRows] = useState(null);
  // A read that started before a press must not undo it on the screen.
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const next = await tileMarks(gameId);
      if (mine === seq.current) setRows(next);
    } catch { /* the marks on screen stay until the next read */ }
  }, [gameId, tileMarks]);

  useEffect(() => { if (active) load(); }, [active, load, feedKey]);
  useEffect(() => {
    if (!active) return undefined;
    const look = () => { if (!document.hidden) load(); };
    const id = setInterval(look, POLL_MS);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', look); };
  }, [active, load]);

  const toggle = useCallback(async (tileId, on) => {
    await tileMark(tileId, on);
    await load();
  }, [load, tileMark]);

  const marks = useMemo(() => (active && rows ? marksByTile(rows) : NONE), [active, rows]);
  return { marks, toggle };
}
