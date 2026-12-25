-- ============================================================
-- A page asks only for what changed
-- ============================================================
--
-- Every open board reads itself again every half minute or so, in case live
-- updates dropped a row, and once more for every row that does arrive. Each
-- time the whole board came back: 262 KB for a full 10 by 10 bingo, nearly all
-- of it tile texts that had not changed since the page was opened.
--
-- The page now sends along what it has, as short fingerprints, and gets back
-- only the parts whose fingerprint differs. For the tiles that goes per tile:
-- one screenshot handed in sends one tile, not a hundred.
--
-- It is the same board: board_for_me or admin_board_for_team is called as
-- before and decides who may see what. This function runs with the caller's
-- own rights and only leaves things out. A fingerprint a page makes up gets it
-- nothing it could not have asked for outright.
--
--   p_have    {} for everything, or the `have` of the last answer.
--   p_team_id the team an organiser is looking in on; null for one's own board.
--
-- Answers:
--   have   fingerprints to send next time, for the parts that changed only
--   parts  { key: value } for the board's keys that changed
--   tiles  absent when no tile changed; else one entry per tile in board
--          order: the tile, or null for "the one you have in this place"

create or replace function board_if_new(
  p_game_id uuid,
  p_have    jsonb     default '{}'::jsonb,
  p_team_id uuid      default null,
  p_role    team_role default 'member'
)
returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_board  jsonb;
  v_have   jsonb := '{}'::jsonb;
  v_parts  jsonb := '{}'::jsonb;
  v_out    jsonb;
  v_old    text;
  v_prints text;
  v_tiles  jsonb;
  v_print  text;
  r        record;
begin
  v_board := case when p_team_id is null then board_for_me(p_game_id)
                  else admin_board_for_team(p_game_id, p_team_id, p_role) end;

  for r in select e.key, e.value from jsonb_each(v_board) e where e.key <> 'tiles' loop
    v_print := left(md5(r.value::text), 16);
    if v_print is distinct from (p_have ->> r.key) then
      v_have  := v_have  || jsonb_build_object(r.key, v_print);
      v_parts := v_parts || jsonb_build_object(r.key, r.value);
    end if;
  end loop;

  -- Eight characters a tile, one after the other in board order. The tile's id
  -- is part of what is fingerprinted, so a tile that moved to another place in
  -- the list never passes for the one that stood there.
  v_old := coalesce(p_have ->> 'tiles', '');
  select coalesce(string_agg(t.print, '' order by t.n), ''),
         jsonb_agg(case when t.print = substr(v_old, (t.n - 1)::int * 8 + 1, 8)
                        then 'null'::jsonb else t.tile end order by t.n)
    into v_prints, v_tiles
    from (
      select x.tile, left(md5(x.tile::text), 8) as print,
             row_number() over (order by (x.tile ->> 'position')::int, x.tile ->> 'id') as n
        from jsonb_array_elements(coalesce(nullif(v_board -> 'tiles', 'null'::jsonb), '[]'::jsonb)) x(tile)
    ) t;

  v_out := jsonb_build_object('have', v_have, 'parts', v_parts);
  if v_prints is distinct from (p_have ->> 'tiles') then
    v_out := jsonb_set(v_out, '{have,tiles}', to_jsonb(v_prints))
             || jsonb_build_object('tiles', coalesce(v_tiles, '[]'::jsonb));
  end if;
  return v_out;
end;
$$;

comment on function board_if_new(uuid, jsonb, uuid, team_role) is
  'The board of board_for_me / admin_board_for_team, without the parts whose fingerprint the page sent back.';

revoke execute on function board_if_new(uuid, jsonb, uuid, team_role) from public, anon;
grant  execute on function board_if_new(uuid, jsonb, uuid, team_role) to authenticated;
