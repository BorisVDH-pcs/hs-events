-- Moderators see the screenshots of the games they run
-- (scripts/moderator-pictures-smoke-test.sql).
--
-- The lists were theirs already: admin_list_evidence, the challenge entries
-- and the pets and jars all ask may_manage_game(). The files behind them were
-- not. The storage policies knew admins and the team itself, so a moderator
-- got every row with a grey box where its picture belongs, and an upload while
-- acting for a team was refused. Only buy-ins had it right (20261207180000).
--
-- Policies of their own beside the ones that exist, so what a player or an
-- admin may do is untouched. Which game a file belongs to is in its path:
--
--   evidence   {game}/{team}/{claim}/{file}
--              challenge/{game}/{entry}/{file}
--   pet-jar    {game}/{team}/{file}

/** Whether the caller runs the game this folder is named after. */
create or replace function may_manage_folder(p_game text)
returns boolean
language sql stable
security definer set search_path = public as $fn$
  -- Compared as text: a malformed path must fail the check, not raise a cast
  -- error inside a storage policy.
  select exists (select 1 from games g where g.id::text = p_game and may_manage_game(g.id));
$fn$;

/** The same, for a file handed in for one of that game's teams. */
create or replace function may_manage_team_folder(p_game text, p_team text)
returns boolean
language sql stable
security definer set search_path = public as $fn$
  select may_manage_folder(p_game)
     and exists (select 1 from teams t where t.id::text = p_team and t.game_id::text = p_game);
$fn$;

revoke execute on function may_manage_folder(text) from public, anon;
grant  execute on function may_manage_folder(text) to authenticated;
revoke execute on function may_manage_team_folder(text, text) from public, anon;
grant  execute on function may_manage_team_folder(text, text) to authenticated;

drop policy if exists managed_game_objects_read on storage.objects;
create policy managed_game_objects_read on storage.objects
  for select to authenticated using (
    bucket_id in ('evidence', 'pet-jar')
    and may_manage_folder(case when bucket_id = 'evidence' and (storage.foldername(name))[1] = 'challenge'
                               then (storage.foldername(name))[2]
                               else (storage.foldername(name))[1] end)
  );

-- Only what acting for a team hands in. A challenge number is corrected by
-- hand and a buy-in is the player's own.
drop policy if exists managed_game_objects_write on storage.objects;
create policy managed_game_objects_write on storage.objects
  for insert to authenticated with check (
    bucket_id in ('evidence', 'pet-jar')
    and may_manage_team_folder((storage.foldername(name))[1], (storage.foldername(name))[2])
  );
