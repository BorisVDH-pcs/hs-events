-- Buy-ins: what an event costs to enter, who has paid it, and what arrived.
--
-- 2026-12-07: events with a buy-in were tracked by hand -- a Discord thread of
-- trade screenshots and a spreadsheet of who had paid. Three things were asked
-- for: a place to set the buy-in, a place for a player to hand in proof of
-- payment, and a place to write down what actually arrived, which may be more
-- than the buy-in because people donate.
--
-- EVERY MODE, NO RULE CHANGED. A buy-in hangs off the game, not off a board or
-- a ladder, so battleships, bingo, snakes, territory, regions and challenges
-- all get it from the same three tables, and nothing any mode does to score,
-- start or end looks at them. An event with no buy-in set behaves exactly as
-- it did before this migration.
--
-- NOT A GATE. An unpaid player can still play. Organisers decide what to do
-- about somebody who has not paid; this only makes sure they can see it.
--
-- HOW A PLAYER PAYS. In game: trade the amount to the name the organiser gave,
-- or put it in the clan coffer, then hand in a screenshot of either. The
-- player says which, so an organiser knows whether to look at their trade log
-- or at the coffer.
--
-- Money is gp in TENTHS OF A MILLION, the unit lib/millions.js and a
-- challenge's loot value already use: 25m is 250.
--
-- Like every table here: RLS on, no policies, every grant revoked. Reads and
-- writes go through the security definer functions at the bottom.

-- ============================================================
-- 1. What the event costs
-- ============================================================

create table game_buyins (
  game_id    uuid        primary key references games(id) on delete cascade,
  amount     bigint      not null,

  -- Where it goes. A name to trade, the clan coffer, or both -- but at least
  -- one, or a player has been told to pay and not where.
  pay_to     text,
  coffer     boolean     not null default true,

  -- Anything else the organiser wants said: a deadline, "ask Boris if you
  -- are short". Shown to players under the instructions.
  note       text,

  -- Whether players see the total collected. The total only, never who paid:
  -- that stays with the organisers.
  show_pot   boolean     not null default true,

  updated_by uuid        references profiles(id) on delete set null,
  updated_at timestamptz not null default now(),

  constraint game_buyins_amount_check check (amount between 1 and 100000),
  constraint game_buyins_somewhere_check
    check (coffer or nullif(btrim(coalesce(pay_to, '')), '') is not null)
);

comment on table game_buyins is
  'One row per event with a buy-in. No row = no buy-in, and nothing about one is shown anywhere.';
comment on column game_buyins.amount is
  'gp in TENTHS OF A MILLION, as lib/millions.js: 25m is 250.';

alter table game_buyins enable row level security;
revoke all on game_buyins from anon, authenticated;

-- ============================================================
-- 2. Who has paid
-- ============================================================
-- One row per player per event, from the moment either side does anything.
-- No row is "not paid yet".
--
--   sent     the player handed in proof and it waits for an organiser
--   paid     an organiser saw it arrive; `received` is what arrived
--   refused  an organiser could not find it; `refused_note` says why, and the
--            player can send again
--
-- `claimed` is the player's number and `received` the organiser's. Both are
-- kept, because they are allowed to differ -- a donation the player forgot to
-- mention, or a trade that came up short -- and the difference is exactly what
-- an organiser needs to see.

create table buyin_payments (
  id           uuid        primary key default gen_random_uuid(),
  game_id      uuid        not null references games(id) on delete cascade,
  profile_id   uuid        not null references profiles(id) on delete cascade,
  status       text        not null default 'sent',
  paid_via     text,
  claimed      bigint,
  received     bigint,
  note         text,
  refused_note text,
  sent_at      timestamptz,
  checked_by   uuid        references profiles(id) on delete set null,
  checked_at   timestamptz,

  -- Written by an organiser for somebody who paid without handing anything
  -- in -- in person, or straight into the clan bank. Undoing one removes it,
  -- since there is no player's submission underneath to go back to.
  recorded     boolean     not null default false,

  created_at   timestamptz not null default now(),

  unique (game_id, profile_id),

  constraint buyin_payments_status_check  check (status in ('sent', 'paid', 'refused')),
  constraint buyin_payments_via_check     check (paid_via is null or paid_via in ('trade', 'coffer')),
  constraint buyin_payments_claimed_check check (claimed is null or claimed between 0 and 100000),
  constraint buyin_payments_received_check check (received is null or received between 0 and 100000),
  constraint buyin_payments_paid_check    check (status <> 'paid' or received is not null)
);

comment on table buyin_payments is
  'One row per player per event once either side has done something. No row = not paid yet.';

create index idx_buyin_payments_game on buyin_payments(game_id);

alter table buyin_payments enable row level security;
revoke all on buyin_payments from anon, authenticated;

-- The screenshots behind a payment. Several, because a buy-in is sometimes
-- paid in two trades.
create table buyin_shots (
  id           uuid        primary key default gen_random_uuid(),
  payment_id   uuid        not null references buyin_payments(id) on delete cascade,
  storage_path text        not null unique,
  added_at     timestamptz not null default now()
);

create index idx_buyin_shots_payment on buyin_shots(payment_id);

alter table buyin_shots enable row level security;
revoke all on buyin_shots from anon, authenticated;

create or replace function buyin_max_shots() returns int
language sql immutable as $fn$ select 4 $fn$;

-- ============================================================
-- 3. Who is in an event
-- ============================================================
-- Three ways in, and a player in any of them owes the buy-in: signed up for a
-- board event, put on a team by an organiser (signed up or not -- see
-- 20261026160000), or entered in a challenge.

create or replace function buyin_participants(p_game_id uuid)
returns table (profile_id uuid)
language sql stable
security definer set search_path = public as $fn$
  select s.profile_id from game_signups s where s.game_id = p_game_id
  union
  select m.profile_id from team_members m
    join teams t on t.id = m.team_id
   where t.game_id = p_game_id
  union
  select e.profile_id from challenge_entries e where e.game_id = p_game_id;
$fn$;

revoke execute on function buyin_participants(uuid) from public, anon, authenticated;

-- ============================================================
-- 4. The screenshots' folder
-- ============================================================
-- The same private `evidence` bucket, a third namespace beside the team
-- folders of 0021 and challenge/ of 20261026140000:
--
--     buyin/{game_id}/{profile_id}/{uuid}.webp
--
-- A player writes and reads under their own id only. Organisers read the whole
-- event's folder -- moderators included, which the team folders' is_admin()
-- read does not cover -- and buyin_send re-derives the prefix, so a file
-- dropped under the wrong event is never registered against it.

create or replace function buyin_may_read_folder(p_game text)
returns boolean
language sql stable
security definer set search_path = public as $fn$
  -- Compared as text: a malformed path must fail the check, not raise a cast
  -- error inside a storage policy.
  select exists (select 1 from games g where g.id::text = p_game and may_manage_game(g.id));
$fn$;

revoke execute on function buyin_may_read_folder(text) from public, anon;
grant  execute on function buyin_may_read_folder(text) to authenticated;

drop policy if exists buyin_objects_read on storage.objects;
create policy buyin_objects_read on storage.objects
  for select using (
    bucket_id = 'evidence'
    and (storage.foldername(name))[1] = 'buyin'
    and ((storage.foldername(name))[3] = auth.uid()::text
         or buyin_may_read_folder((storage.foldername(name))[2]))
  );

drop policy if exists buyin_objects_write on storage.objects;
create policy buyin_objects_write on storage.objects
  for insert with check (
    bucket_id = 'evidence'
    and (storage.foldername(name))[1] = 'buyin'
    and (storage.foldername(name))[3] = auth.uid()::text
  );

-- ============================================================
-- 5. One payment, as a screen wants it
-- ============================================================

create or replace function buyin_payment_json(p buyin_payments)
returns jsonb
language sql stable
security definer set search_path = public as $fn$
  select case when p.id is null then null else jsonb_build_object(
    'status',       p.status,
    'paid_via',     p.paid_via,
    'claimed',      p.claimed,
    'received',     p.received,
    'note',         p.note,
    'refused_note', p.refused_note,
    'sent_at',      p.sent_at,
    'checked_at',   p.checked_at,
    'checked_by_name', (select display_name from profiles where id = p.checked_by),
    'recorded',     p.recorded,
    'shots',        coalesce((select jsonb_agg(jsonb_build_object(
                                 'id', s.id, 'storage_path', s.storage_path, 'added_at', s.added_at)
                                 order by s.added_at)
                                from buyin_shots s where s.payment_id = p.id), '[]'::jsonb))
  end;
$fn$;

revoke execute on function buyin_payment_json(buyin_payments) from public, anon, authenticated;

-- ============================================================
-- 6. The player's side
-- ============================================================

-- The buy-in for one event and where the caller stands with it. Null when the
-- event has none, which is how every screen knows to draw nothing.
create or replace function buyin_mine(p_game_id uuid)
returns jsonb
language plpgsql stable
security definer set search_path = public as $fn$
declare
  v_b   game_buyins%rowtype;
  v_p   buyin_payments%rowtype;
  v_pot bigint;
  v_n   int;
begin
  if auth.uid() is null then return null; end if;
  select * into v_b from game_buyins where game_id = p_game_id;
  if not found then return null; end if;

  select * into v_p from buyin_payments
   where game_id = p_game_id and profile_id = auth.uid();

  if v_b.show_pot then
    select coalesce(sum(received), 0), count(*) into v_pot, v_n
      from buyin_payments where game_id = p_game_id and status = 'paid';
  end if;

  return jsonb_build_object(
    'amount',   v_b.amount,
    'pay_to',   v_b.pay_to,
    'coffer',   v_b.coffer,
    'note',     v_b.note,
    'show_pot', v_b.show_pot,
    'pot',      v_pot,
    'pot_paid', v_n,
    'in_event', exists (select 1 from buyin_participants(p_game_id) x where x.profile_id = auth.uid()),
    'payment',  buyin_payment_json(v_p));
end;
$fn$;

revoke execute on function buyin_mine(uuid) from public, anon;
grant  execute on function buyin_mine(uuid) to authenticated;

-- Hand in proof: one screenshot, already uploaded, plus what was sent and how.
-- The first call makes the payment; later ones add a screenshot and update the
-- amount (a second trade), and a refused payment goes back to waiting.
create or replace function buyin_send(
  p_game_id      uuid,
  p_claimed      bigint,
  p_paid_via     text,
  p_storage_path text,
  p_note         text default null)
returns uuid
language plpgsql
security definer set search_path = public as $fn$
declare
  v_b      game_buyins%rowtype;
  v_p      buyin_payments%rowtype;
  v_prefix text;
  v_n      int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;

  select * into v_b from game_buyins where game_id = p_game_id;
  if not found then raise exception 'This event has no buy-in'; end if;

  if not exists (select 1 from buyin_participants(p_game_id) x where x.profile_id = auth.uid()) then
    raise exception 'You are not in this event';
  end if;

  if p_claimed is null or p_claimed < 1 or p_claimed > 100000 then
    raise exception 'Say how much you sent';
  end if;
  -- `is null or`: a null is not "not in" anything, and would slip through.
  if p_paid_via is null or p_paid_via not in ('trade', 'coffer') then
    raise exception 'Say whether you traded it or put it in the coffer';
  end if;
  if p_paid_via = 'coffer' and not v_b.coffer then
    raise exception 'This event is not paid into the clan coffer';
  end if;
  if p_paid_via = 'trade' and nullif(btrim(coalesce(v_b.pay_to, '')), '') is null then
    raise exception 'This event is paid into the clan coffer, not by trade';
  end if;

  -- Re-derived, never trusted from the client: the bucket lets a player write
  -- under their own id in any event's folder.
  v_prefix := 'buyin/' || p_game_id || '/' || auth.uid() || '/';
  if coalesce(btrim(p_storage_path), '') = '' or position(v_prefix in btrim(p_storage_path)) <> 1 then
    raise exception 'That picture is not filed under this event';
  end if;

  select * into v_p from buyin_payments
   where game_id = p_game_id and profile_id = auth.uid()
   for update;

  if found and v_p.status = 'paid' then
    raise exception 'An organiser has already marked this paid — ask them if something is wrong';
  end if;

  if found then
    select count(*) into v_n from buyin_shots where payment_id = v_p.id;
    if v_n >= buyin_max_shots() then
      raise exception 'That is enough screenshots for one buy-in';
    end if;

    update buyin_payments
       set status = 'sent', claimed = p_claimed, paid_via = p_paid_via,
           note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), note),
           refused_note = null, sent_at = now(),
           checked_by = null, checked_at = null, received = null
     where id = v_p.id;
  else
    insert into buyin_payments (game_id, profile_id, status, claimed, paid_via, note, sent_at)
    values (p_game_id, auth.uid(), 'sent', p_claimed, p_paid_via,
            nullif(btrim(coalesce(p_note, '')), ''), now())
    returning * into v_p;
  end if;

  insert into buyin_shots (payment_id, storage_path) values (v_p.id, btrim(p_storage_path));
  return v_p.id;
end;
$fn$;

revoke execute on function buyin_send(uuid, bigint, text, text, text) from public, anon;
grant  execute on function buyin_send(uuid, bigint, text, text, text) to authenticated;

-- Every event the caller is in, still to finish, whose buy-in they still owe:
-- for the "Buy-in due" mark on Home. Ids only.
create or replace function buyin_due()
returns jsonb
language sql stable
security definer set search_path = public as $fn$
  select coalesce(jsonb_agg(b.game_id), '[]'::jsonb)
    from game_buyins b
    join games g on g.id = b.game_id
   where auth.uid() is not null
     and g.status <> 'finished'
     and exists (select 1 from buyin_participants(b.game_id) x where x.profile_id = auth.uid())
     and not exists (select 1 from buyin_payments p
                      where p.game_id = b.game_id and p.profile_id = auth.uid()
                        and p.status in ('sent', 'paid'));
$fn$;

revoke execute on function buyin_due() from public, anon;
grant  execute on function buyin_due() to authenticated;

-- ============================================================
-- 7. The organiser's side
-- ============================================================

-- Set, change or take off the buy-in. A null or zero amount takes it off; the
-- payments already made stay, and come back if the buy-in is put on again.
create or replace function admin_buyin_set(
  p_game_id  uuid,
  p_amount   bigint,
  p_pay_to   text    default null,
  p_coffer   boolean default true,
  p_note     text    default null,
  p_show_pot boolean default true)
returns void
language plpgsql
security definer set search_path = public as $fn$
begin
  if not exists (select 1 from games where id = p_game_id) then raise exception 'No such game'; end if;
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;

  if coalesce(p_amount, 0) = 0 then
    delete from game_buyins where game_id = p_game_id;
    return;
  end if;
  if p_amount < 1 or p_amount > 100000 then
    raise exception 'A buy-in is between 0.1m and 10,000m';
  end if;
  if not coalesce(p_coffer, false) and nullif(btrim(coalesce(p_pay_to, '')), '') is null then
    raise exception 'Say who to pay, or let players use the clan coffer';
  end if;

  insert into game_buyins (game_id, amount, pay_to, coffer, note, show_pot, updated_by, updated_at)
  values (p_game_id, p_amount, nullif(btrim(coalesce(p_pay_to, '')), ''), coalesce(p_coffer, false),
          nullif(btrim(coalesce(p_note, '')), ''), coalesce(p_show_pot, true), auth.uid(), now())
  on conflict (game_id) do update
    set amount = excluded.amount, pay_to = excluded.pay_to, coffer = excluded.coffer,
        note = excluded.note, show_pot = excluded.show_pot,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end;
$fn$;

revoke execute on function admin_buyin_set(uuid, bigint, text, boolean, text, boolean) from public, anon;
grant  execute on function admin_buyin_set(uuid, bigint, text, boolean, text, boolean) to authenticated;

-- Everyone in the event, paid or not, plus anybody who paid and has since
-- left -- they are owed a refund or a word, and dropping them would hide it.
create or replace function admin_buyins(p_game_id uuid)
returns jsonb
language plpgsql stable
security definer set search_path = public as $fn$
declare
  v_b game_buyins%rowtype;
begin
  if not exists (select 1 from games where id = p_game_id) then raise exception 'No such game'; end if;
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;

  select * into v_b from game_buyins where game_id = p_game_id;

  return jsonb_build_object(
    'setup', case when v_b.game_id is null then null else jsonb_build_object(
               'amount', v_b.amount, 'pay_to', v_b.pay_to, 'coffer', v_b.coffer,
               'note', v_b.note, 'show_pot', v_b.show_pot) end,
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
               'profile_id', w.profile_id,
               'name',       pr.display_name,
               'rsn',        coalesce(
                               (select e.rsn from challenge_entries e
                                 where e.game_id = p_game_id and e.profile_id = w.profile_id),
                               (select s.rsn from game_signups s
                                 where s.game_id = p_game_id and s.profile_id = w.profile_id),
                               pr.rsn),
               'team',       coalesce(
                               (select t.name from team_members m join teams t on t.id = m.team_id
                                 where t.game_id = p_game_id and m.profile_id = w.profile_id limit 1),
                               (select t.name from challenge_entries e join teams t on t.id = e.team_id
                                 where e.game_id = p_game_id and e.profile_id = w.profile_id)),
               'in_event',   w.in_event,
               'payment',    buyin_payment_json(p))
             order by lower(pr.display_name))
        from (
          select x.profile_id, true as in_event from buyin_participants(p_game_id) x
          union
          select bp.profile_id, false from buyin_payments bp
           where bp.game_id = p_game_id
             and bp.profile_id not in (select y.profile_id from buyin_participants(p_game_id) y)
        ) w
        join profiles pr on pr.id = w.profile_id
        left join buyin_payments p on p.game_id = p_game_id and p.profile_id = w.profile_id
    ), '[]'::jsonb));
end;
$fn$;

revoke execute on function admin_buyins(uuid) from public, anon;
grant  execute on function admin_buyins(uuid) to authenticated;

-- Mark paid with what arrived. On a payment the player sent this confirms it;
-- for somebody with nothing sent it records one, for a buy-in paid in person.
create or replace function admin_buyin_mark(
  p_game_id    uuid,
  p_profile_id uuid,
  p_received   bigint,
  p_paid_via   text default null)
returns void
language plpgsql
security definer set search_path = public as $fn$
begin
  if not exists (select 1 from games where id = p_game_id) then raise exception 'No such game'; end if;
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  if not exists (select 1 from game_buyins where game_id = p_game_id) then
    raise exception 'This event has no buy-in';
  end if;
  if p_received is null or p_received < 0 or p_received > 100000 then
    raise exception 'Say how much arrived';
  end if;
  if p_paid_via is not null and p_paid_via not in ('trade', 'coffer') then
    raise exception 'Traded or the coffer';
  end if;

  if exists (select 1 from buyin_payments where game_id = p_game_id and profile_id = p_profile_id) then
    update buyin_payments
       set status = 'paid', received = p_received, refused_note = null,
           paid_via = coalesce(p_paid_via, paid_via),
           checked_by = auth.uid(), checked_at = now()
     where game_id = p_game_id and profile_id = p_profile_id;
  else
    if not exists (select 1 from buyin_participants(p_game_id) x where x.profile_id = p_profile_id) then
      raise exception 'That player is not in this event';
    end if;
    insert into buyin_payments (game_id, profile_id, status, received, paid_via,
                                recorded, checked_by, checked_at)
    values (p_game_id, p_profile_id, 'paid', p_received, p_paid_via, true, auth.uid(), now());
  end if;
end;
$fn$;

revoke execute on function admin_buyin_mark(uuid, uuid, bigint, text) from public, anon;
grant  execute on function admin_buyin_mark(uuid, uuid, bigint, text) to authenticated;

-- Not found: back to the player with a reason they will see.
create or replace function admin_buyin_refuse(p_game_id uuid, p_profile_id uuid, p_reason text)
returns void
language plpgsql
security definer set search_path = public as $fn$
begin
  if not exists (select 1 from games where id = p_game_id) then raise exception 'No such game'; end if;
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'Say what is wrong, so they know what to send';
  end if;

  update buyin_payments
     set status = 'refused', received = null, refused_note = btrim(p_reason),
         checked_by = auth.uid(), checked_at = now()
   where game_id = p_game_id and profile_id = p_profile_id and status = 'sent';
  if not found then raise exception 'There is nothing waiting from that player'; end if;
end;
$fn$;

revoke execute on function admin_buyin_refuse(uuid, uuid, text) from public, anon;
grant  execute on function admin_buyin_refuse(uuid, uuid, text) to authenticated;

-- Take back a decision. A payment the player sent goes back to waiting; one an
-- organiser recorded with nothing sent is removed, as there is nothing under it.
create or replace function admin_buyin_undo(p_game_id uuid, p_profile_id uuid)
returns void
language plpgsql
security definer set search_path = public as $fn$
declare
  v_p buyin_payments%rowtype;
begin
  if not exists (select 1 from games where id = p_game_id) then raise exception 'No such game'; end if;
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;

  select * into v_p from buyin_payments where game_id = p_game_id and profile_id = p_profile_id;
  if not found or v_p.status = 'sent' then raise exception 'Nothing to undo'; end if;

  if v_p.recorded and not exists (select 1 from buyin_shots where payment_id = v_p.id) then
    delete from buyin_payments where id = v_p.id;
  else
    update buyin_payments
       set status = 'sent', received = null, refused_note = null,
           checked_by = null, checked_at = null
     where id = v_p.id;
  end if;
end;
$fn$;

revoke execute on function admin_buyin_undo(uuid, uuid) from public, anon;
grant  execute on function admin_buyin_undo(uuid, uuid) to authenticated;
