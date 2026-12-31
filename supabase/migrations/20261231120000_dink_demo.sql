-- ============================================================
-- The Dink demo: a player tries out their own Dink
-- ============================================================
--
-- Four easy tasks a player does alone, whenever they like, with their real
-- Dink: any drop, a cowhide, three raw chicken, 1,000 GP of loot together.
-- When a drop arrives that would not count in an event (no screenshot, a
-- RuneScape name that is not on the account, a Leagues world), the demo says so.
--
-- Not a game: no team, no host, no end, and nothing in it touches an event.
-- A real drop still counts in a real event exactly as it did. The intake
-- function tells the demo about a drop with dink_demo_note, beside whatever
-- else it does with it, and only for players who opened the demo.
--
-- Screenshots are looked at and never kept.
--
-- Organisers only, until an admin opens it to everybody (dink_demo_open).

-- ------------------------------------------------------------
-- 1. Tables
-- ------------------------------------------------------------

create table dink_demo_settings (
  one         boolean primary key default true check (one),
  open_to_all boolean not null default false
);
insert into dink_demo_settings default values;

create table dink_demo_players (
  profile_id uuid        primary key references profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  drops      int         not null default 0,
  cowhides   int         not null default 0,
  chickens   int         not null default 0,
  gp         bigint      not null default 0,
  done_at    timestamptz
);

-- The last twenty things Dink sent, newest kept.
create table dink_demo_drops (
  id         bigint      generated always as identity primary key,
  profile_id uuid        not null references dink_demo_players(profile_id) on delete cascade,
  at         timestamptz not null default now(),
  dedupe_key text        not null,
  rsn        text,
  source     text,
  items      text,
  gp         bigint      not null default 0,
  -- Null: it counted.
  problem    text,
  unique (profile_id, dedupe_key)
);

alter table dink_demo_settings enable row level security;
alter table dink_demo_players  enable row level security;
alter table dink_demo_drops    enable row level security;
revoke all on dink_demo_settings, dink_demo_players, dink_demo_drops from public, anon, authenticated;

-- ------------------------------------------------------------
-- 2. Who may play it, and who is done
-- ------------------------------------------------------------

create function dink_demo_allowed() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and ((select open_to_all from dink_demo_settings) or is_admin() or is_moderator());
$$;

create function dink_demo_tasks_done(p dink_demo_players) returns int
language sql immutable set search_path = public as $$
  select (p.drops >= 1)::int + (p.cowhides >= 1)::int + (p.chickens >= 3)::int + (p.gp >= 1000)::int;
$$;

-- ------------------------------------------------------------
-- 3. The player's own side
-- ------------------------------------------------------------

create function dink_demo_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v    dink_demo_players%rowtype;
begin
  if not dink_demo_allowed() then return jsonb_build_object('allowed', false); end if;
  select * into v from dink_demo_players where profile_id = v_me;
  return jsonb_build_object(
    'allowed',     true,
    'open_to_all', (select open_to_all from dink_demo_settings),
    'started',     v.profile_id is not null,
    'done',        v.done_at is not null,
    'drops',       coalesce(v.drops, 0),
    'cowhides',    coalesce(v.cowhides, 0),
    'chickens',    coalesce(v.chickens, 0),
    'gp',          coalesce(v.gp, 0),
    'names',       coalesce((select jsonb_agg(a.rsn order by a.is_primary desc, a.created_at)
                               from profile_accounts a where a.profile_id = v_me), '[]'::jsonb),
    'link',        (select jsonb_build_object('used_at', max(t.last_used_at))
                      from plugin_tokens t where t.profile_id = v_me and t.revoked_at is null
                    having count(*) > 0),
    'arrived',     coalesce((select jsonb_agg(jsonb_build_object(
                                      'id', d.id, 'at', d.at, 'rsn', d.rsn, 'source', d.source,
                                      'items', d.items, 'gp', d.gp, 'problem', d.problem) order by d.id desc)
                               from dink_demo_drops d where d.profile_id = v_me), '[]'::jsonb));
end;
$$;

-- Opening the demo, and starting it over.
create function dink_demo_start(p_again boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not dink_demo_allowed() then raise exception 'The Dink demo is not open yet'; end if;
  if p_again then delete from dink_demo_players where profile_id = auth.uid(); end if;
  insert into dink_demo_players (profile_id) values (auth.uid()) on conflict do nothing;
end;
$$;

-- ------------------------------------------------------------
-- 4. What Dink sent (the intake function only)
-- ------------------------------------------------------------
-- p_problem is what the intake function saw. An unknown name is found here,
-- and said first: nothing else matters until that is right.
-- p_items is [{"name", "quantity", "value"}], value for the whole stack.

create function dink_demo_note(
  p_token text, p_rsn text, p_dedupe text, p_problem text, p_from text, p_items jsonb)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me      uuid := plugin_as(p_token);
  v_items   jsonb := case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end;
  v_problem text := p_problem;
  v_gp      bigint;
  v_id      bigint;
begin
  -- Locked, so two drops at once are added one after the other.
  perform 1 from dink_demo_players where profile_id = v_me for update;
  if not found then return; end if;

  if v_problem = 'not_loot' then
    -- A level or a quest: only worth saying to somebody whose loot never came.
    if exists (select 1 from dink_demo_drops where profile_id = v_me) then return; end if;
  elsif p_rsn is null or not plugin_rsn_ok(p_rsn) then
    v_problem := 'unknown_name';
  end if;

  select coalesce(sum((i ->> 'value')::numeric), 0)::bigint into v_gp from jsonb_array_elements(v_items) i;

  insert into dink_demo_drops (profile_id, dedupe_key, rsn, source, items, gp, problem)
  values (v_me, p_dedupe, left(replace(p_rsn, chr(160), ' '), 40), left(p_from, 80),
          (select left(string_agg(i ->> 'name', ', ' order by o), 200)
             from jsonb_array_elements(v_items) with ordinality x(i, o)),
          v_gp, v_problem)
  on conflict (profile_id, dedupe_key) do nothing
  returning id into v_id;
  -- Dink sends a message again when it got no answer.
  if v_id is null then return; end if;

  if v_problem is null then
    update dink_demo_players p
       set drops    = p.drops + 1,
           cowhides = p.cowhides + n.cowhides,
           chickens = p.chickens + n.chickens,
           gp       = p.gp + v_gp
      from (select coalesce(sum((i ->> 'quantity')::int) filter (where drop_key(i ->> 'name') = 'cowhide'), 0) as cowhides,
                   coalesce(sum((i ->> 'quantity')::int) filter (where drop_key(i ->> 'name') = 'raw chicken'), 0) as chickens
              from jsonb_array_elements(v_items) i) n
     where p.profile_id = v_me;
    update dink_demo_players p set done_at = now()
     where p.profile_id = v_me and p.done_at is null and dink_demo_tasks_done(p) = 4;
  end if;

  delete from dink_demo_drops where profile_id = v_me and id not in (
    select id from dink_demo_drops where profile_id = v_me order by id desc limit 20);
end;
$$;

-- plugin_match also answers whether this player opened the demo, so that a
-- drop of anybody else costs nothing extra.
do $patch$
declare
  v_def text := replace(pg_get_functiondef('plugin_match(text,text,jsonb)'::regprocedure), E'\r', '');
  v_old text;
begin
  foreach v_old in array array[
    $o$jsonb_build_object('account_ok', false,$o$, $o$jsonb_build_object('account_ok', true,$o$]
  loop
    if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
      raise exception 'nothing patched -- plugin_match is not as expected';
    end if;
    v_def := replace(v_def, v_old, v_old
      || $n$ 'demo', exists (select 1 from dink_demo_players d where d.profile_id = v_me),$n$);
  end loop;
  execute v_def;
end;
$patch$;

-- ------------------------------------------------------------
-- 5. The organisers' side
-- ------------------------------------------------------------

-- Everybody on the site and how far they are.
--   ready     all four tasks done
--   problem   the last thing that arrived did not count (problem says why)
--   going     drops arrive, not done yet
--   waiting   opened the demo, nothing arrived
--   link      has a Dink link, never opened the demo
--   none      nothing yet
create function admin_dink_demo_ready() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_admin() or is_moderator()) then raise exception 'Organisers only'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id, 'name', p.display_name, 'done', coalesce(dink_demo_tasks_done(d), 0),
             'problem', l.problem,
             'state', case
               when d.done_at is not null then 'ready'
               when l.problem is not null then 'problem'
               when l.id is not null then 'going'
               when d.profile_id is not null then 'waiting'
               when exists (select 1 from plugin_tokens t
                             where t.profile_id = p.id and t.revoked_at is null) then 'link'
               else 'none' end)
           order by lower(p.display_name))
      from profiles p
      left join dink_demo_players d on d.profile_id = p.id
      left join lateral (select x.id, x.problem from dink_demo_drops x
                          where x.profile_id = p.id order by x.id desc limit 1) l on true
  ), '[]'::jsonb);
end;
$$;

create function admin_dink_demo_open(p_open boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if p_open is null then raise exception 'Say open or not'; end if;
  update dink_demo_settings set open_to_all = p_open where one;
end;
$$;

-- ------------------------------------------------------------
-- 6. Grants
-- ------------------------------------------------------------

revoke execute on function dink_demo_allowed()                                    from public, anon, authenticated, service_role;
revoke execute on function dink_demo_tasks_done(dink_demo_players)                from public, anon, authenticated, service_role;
revoke execute on function dink_demo_note(text, text, text, text, text, jsonb)    from public, anon, authenticated;
revoke execute on function dink_demo_state()                                      from public, anon, service_role;
revoke execute on function dink_demo_start(boolean)                               from public, anon, service_role;
revoke execute on function admin_dink_demo_ready()                                from public, anon, service_role;
revoke execute on function admin_dink_demo_open(boolean)                          from public, anon, service_role;

grant execute on function dink_demo_note(text, text, text, text, text, jsonb)     to service_role;
grant execute on function dink_demo_state()                                       to authenticated;
grant execute on function dink_demo_start(boolean)                                to authenticated;
grant execute on function admin_dink_demo_ready()                                 to authenticated;
grant execute on function admin_dink_demo_open(boolean)                           to authenticated;
