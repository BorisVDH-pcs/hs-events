import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { NO_COPY, applyBoard } from '../lib/boardDelta.js';
import {
  longAway, readSeen, recapBetween, writeSeen,
} from '../lib/away.js';

const TICK_MS = 60000;

const myTeamOn = (board) => (board.teams ?? []).find((t) => (board.memberships ?? []).some((m) => m.team_id === t.id))?.id ?? null;

/**
 * What happened in the player's running game while they were away, once: the
 * recap (lib/away.js) or null, and `close`.
 *
 * The board is remembered on this device for as long as it is on screen. On
 * Home the board of a game last seen hours ago is read, one request, and
 * compared with that; in a game that was left open the board itself is.
 *
 *   board   the player's own game on screen, or null
 *   games   the player's games, for Home
 */
export default function useAway({ uid, home, games, board, myTeamId }) {
  const [recap, setRecap] = useState(null);
  const close = useCallback(() => setRecap(null), []);
  useEffect(() => setRecap(null), [uid]);

  // In a game: compare, then remember. Every minute as well, because a board on
  // which nothing happens is being looked at too.
  const now = useRef(null);
  now.current = board;
  const look = useCallback(() => {
    const b = now.current;
    if (!uid || !b?.game || document.hidden) return;
    const was = readSeen(uid, b.game.id);
    if (longAway(was)) {
      const news = recapBetween(was, b, myTeamId);
      if (news) setRecap({ ...news, inGame: true });
    }
    writeSeen(uid, b);
  }, [uid, myTeamId]);
  const { game, tiles, standings, scores } = board ?? {};
  useEffect(() => { look(); }, [look, game, tiles, standings, scores]);
  useEffect(() => {
    if (!game?.id) return undefined;
    let id = setInterval(look, TICK_MS);
    // Back at the tab, the fresh board comes first; the minute starts again so
    // that an old one is not taken for what is there now.
    const back = () => { clearInterval(id); id = setInterval(look, TICK_MS); };
    document.addEventListener('visibilitychange', back);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', back); };
  }, [look, game?.id]);

  // On Home: the first running game with news.
  const running = home ? games.filter((g) => g.status === 'active' && (g.teamId || g.joined)).map((g) => g.gameId).join() : '';
  useEffect(() => {
    if (!uid || !supabase || !running) return undefined;
    let live = true;
    (async () => {
      for (const id of running.split(',')) {
        const was = readSeen(uid, id);
        if (!longAway(was)) continue;
        // eslint-disable-next-line no-await-in-loop -- one at a time, and mostly there is one
        const { data, error } = await supabase.rpc('board_if_new', { p_game_id: id, p_have: NO_COPY.have });
        if (!live) return;
        if (error) continue; // no recap is no reason for a red line
        const { board: b } = applyBoard(NO_COPY, data);
        const news = recapBetween(was, b, myTeamOn(b));
        writeSeen(uid, b);
        if (news) { setRecap(news); return; }
      }
    })().catch(() => {});
    return () => { live = false; };
  }, [uid, running]);

  return { recap, close };
}
