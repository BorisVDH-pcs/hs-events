-- ============================================================
-- For the organisers: checked screenshots, storage, errors
-- ============================================================

-- ============================================================
-- 1. "Checked", so two hosts do not look at the same screenshots
-- ============================================================
-- A note between organisers and nothing more: it does not change what counts,
-- and players are never told. That is why it is a table of its own and not a
-- column of tile_evidence, which a team reads.
--
-- row_id is the id the review screen gives a row: a tile_evidence id, or
-- 'pet-' and the id of a traded pet (admin_same_pictures does the same).

create table if not exists evidence_checks (
  game_id    uuid        not null references games(id) on delete cascade,
  row_id     text        not null,
  checked_by uuid        references profiles(id) on delete set null,
  checked_at timestamptz not null default now(),
  primary key (game_id, row_id)
);
create index if not exists idx_evidence_checks_by on evidence_checks (checked_by);
alter table evidence_checks enable row level security;
revoke all on evidence_checks from anon, authenticated;

create or replace function admin_evidence_checks(p_game_id uuid)
returns table (row_id text, checked_by_name text, checked_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  return query
    select c.row_id, p.display_name, c.checked_at
      from evidence_checks c left join profiles p on p.id = c.checked_by
     where c.game_id = p_game_id;
end;
$$;

-- Marks rows as checked, or takes the mark off. Pressing it again changes
-- nothing, so the name on a row is whoever looked first. Ids that are not
-- this game's evidence are left out. Answers how many rows changed.
create or replace function admin_check_evidence(p_game_id uuid, p_row_ids text[], p_on boolean)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_n int;
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  if cardinality(p_row_ids) > 1000 then raise exception 'Too many at once'; end if;
  if p_on then
    insert into evidence_checks (game_id, row_id, checked_by)
    select p_game_id, s.rid, auth.uid()
      from (select e.id::text as rid
              from tile_evidence e join teams t on t.id = e.team_id
             where t.game_id = p_game_id
            union all
            select 'pet-' || x.id from snakes_pet_trades x where x.game_id = p_game_id) s
     where s.rid = any (p_row_ids)
    on conflict do nothing;
  else
    delete from evidence_checks where game_id = p_game_id and row_id = any (p_row_ids);
  end if;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke execute on function admin_evidence_checks(uuid) from public, anon;
revoke execute on function admin_check_evidence(uuid, text[], boolean) from public, anon;
grant  execute on function admin_evidence_checks(uuid) to authenticated;
grant  execute on function admin_check_evidence(uuid, text[], boolean) to authenticated;

-- ============================================================
-- 2. Storage: how much is used, and clearing an old event
-- ============================================================
-- The free plan holds 1 GB of files and nothing ever removed one, not even
-- deleting the event. An admin can now see what each event holds and clear
-- the files of one that is over.
--
-- Files go through the Storage API, from the admin's own browser: deleting
-- rows of storage.objects would leave the files themselves behind. So this
-- part only lists them, and lets an admin delete those and no others.

-- The event a file belongs to, from its path:
--   {game}/{team}/…, challenge/{game}/{entry}/…, buyin/{game}/{player}/…
create or replace function file_game(p_name text)
returns uuid
language sql immutable set search_path = public as $$
  select case when s.g ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then s.g::uuid end
    from (select case when split_part(p_name, '/', 1) in ('challenge', 'buyin')
                      then split_part(p_name, '/', 2) else split_part(p_name, '/', 1) end as g) s;
$$;

-- Whether a file may be cleared: its event is over, or was deleted.
create or replace function file_is_old(p_bucket text, p_name text)
returns boolean
language sql stable security definer set search_path = public as $$
  select p_bucket in ('evidence', 'pet-jar') and file_game(p_name) is not null
     and not exists (select 1 from games g
                      where g.id = file_game(p_name) and g.status <> 'finished');
$$;

drop policy if exists old_files_delete on storage.objects;
create policy old_files_delete on storage.objects
  for delete to authenticated
  using ((select is_admin()) and file_is_old(bucket_id, name));

-- What every event holds, biggest first. game_id null: events that were
-- deleted, taken together.
create or replace function admin_storage_usage()
returns table (game_id uuid, name text, status game_status, ended_at timestamptz,
               files bigint, bytes bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return query
    select g.id, g.name, g.status, g.ended_at,
           count(*), coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
      from storage.objects o
      left join games g on g.id = file_game(o.name)
     group by g.id
     order by 6 desc;
end;
$$;

-- The next files to clear for one event, or (null) for all deleted events.
create or replace function admin_old_files(p_game_id uuid, p_limit int default 100)
returns table (bucket text, path text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if exists (select 1 from games g where g.id = p_game_id and g.status <> 'finished') then
    raise exception 'This event is not over yet';
  end if;
  return query
    select o.bucket_id, o.name from storage.objects o
     where file_is_old(o.bucket_id, o.name)
       and case when p_game_id is null
                then not exists (select 1 from games g where g.id = file_game(o.name))
                else file_game(o.name) = p_game_id end
     order by o.bucket_id, o.name
     limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

revoke execute on function file_game(text) from public, anon;
revoke execute on function file_is_old(text, text) from public, anon;
revoke execute on function admin_storage_usage() from public, anon;
revoke execute on function admin_old_files(uuid, int) from public, anon;
grant  execute on function file_game(text) to authenticated;
grant  execute on function file_is_old(text, text) to authenticated;
grant  execute on function admin_storage_usage() to authenticated;
grant  execute on function admin_old_files(uuid, int) to authenticated;

-- ============================================================
-- 3. Errors players run into
-- ============================================================
-- One row per fault, not per report: the same message in the same place is
-- counted. Signed-in players only, thirty reports an hour each, and at most
-- 200 faults are kept, so nobody can fill the database with it.

create table if not exists client_errors (
  id          uuid        primary key default gen_random_uuid(),
  fingerprint text        not null unique,
  message     text        not null,
  place       text,          -- which screen
  detail      text,          -- the top of the stack
  version     text,          -- of the site, as last reported
  browser     text,          -- as last reported
  times       integer     not null default 1,
  people      uuid[]      not null default '{}',
  first_at    timestamptz not null default now(),
  last_at     timestamptz not null default now()
);
alter table client_errors enable row level security;
revoke all on client_errors from anon, authenticated;

create table if not exists client_error_budget (
  profile_id uuid        primary key references profiles(id) on delete cascade,
  since      timestamptz not null default now(),
  n          integer     not null default 0
);
alter table client_error_budget enable row level security;
revoke all on client_error_budget from anon, authenticated;

create or replace function report_error(
  p_message text, p_place text default null, p_detail text default null,
  p_version text default null, p_browser text default null
)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_message text := left(btrim(coalesce(p_message, '')), 300);
  v_place   text := left(coalesce(p_place, ''), 60);
  v_n       int;
begin
  if auth.uid() is null or v_message = '' then return; end if;
  if not exists (select 1 from profiles where id = auth.uid()) then return; end if;

  insert into client_error_budget as b (profile_id, n) values (auth.uid(), 1)
  on conflict (profile_id) do update
    set n     = case when b.since < now() - interval '1 hour' then 1 else b.n + 1 end,
        since = case when b.since < now() - interval '1 hour' then now() else b.since end
  returning n into v_n;
  if v_n > 30 then return; end if;

  insert into client_errors as e (fingerprint, message, place, detail, version, browser, people)
  values (md5(v_place || E'\n' || v_message), v_message, nullif(v_place, ''),
          left(p_detail, 1500), left(p_version, 40), left(p_browser, 200), array[auth.uid()])
  on conflict (fingerprint) do update
    set times   = e.times + 1,
        last_at = now(),
        detail  = coalesce(excluded.detail, e.detail),
        version = coalesce(excluded.version, e.version),
        browser = coalesce(excluded.browser, e.browser),
        people  = case when auth.uid() = any (e.people) or cardinality(e.people) >= 200
                       then e.people else e.people || auth.uid() end;

  delete from client_errors where id in (
    select id from client_errors order by last_at desc offset 200);
end;
$$;

create or replace function admin_client_errors()
returns table (id uuid, message text, place text, detail text, version text, browser text,
               times integer, people integer, last_name text, first_at timestamptz, last_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return query
    select e.id, e.message, e.place, e.detail, e.version, e.browser, e.times,
           cardinality(e.people),
           (select p.display_name from profiles p where p.id = e.people[cardinality(e.people)]),
           e.first_at, e.last_at
      from client_errors e order by e.last_at desc limit 50;
end;
$$;

-- One fault, or (null) the whole list. It comes back if it happens again.
create or replace function admin_clear_client_errors(p_id uuid default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  delete from client_errors where p_id is null or id = p_id;
end;
$$;

revoke execute on function report_error(text, text, text, text, text) from public, anon;
revoke execute on function admin_client_errors() from public, anon;
revoke execute on function admin_clear_client_errors(uuid) from public, anon;
grant  execute on function report_error(text, text, text, text, text) to authenticated;
grant  execute on function admin_client_errors() to authenticated;
grant  execute on function admin_clear_client_errors(uuid) to authenticated;
