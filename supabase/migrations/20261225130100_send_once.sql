-- ============================================================
-- A screenshot counts once, and only when there is one
-- ============================================================
--
-- SENT AGAIN, COUNTED ONCE. A page whose connection drops after the database
-- wrote the row, but before the answer came back, cannot know it worked. It
-- sends again, and until now that was a second screenshot and a second point.
-- The page now gives each picture one file name and keeps it for every try
-- (lib/sendOnce.js), and the five functions below know a name they have seen:
-- they answer what became of it and change nothing.
--
-- A PICTURE HAS TO BE THERE. The functions checked where a file was said to
-- be, never that it was. Now a row is refused unless its file is in storage.
-- That is a trigger on the tables rather than a check in each function, so the
-- next way to hand something in cannot forget it. Rows already here are left
-- alone.
--
-- THE COPY ON IMGBB is a link the page sends along, and Discord shows it. Only
-- imgbb's own picture address is kept; anything else is dropped, and the
-- submission goes in without one, as it does when imgbb is down.

-- ---- the picture has to be there -----------------------------------------------

create or replace function require_stored_picture()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  -- The one argument is the bucket this table's pictures live in.
  v_bucket text  := tg_argv[0];
  v_new    jsonb := to_jsonb(new);
begin
  -- Challenge shots from before uploads are a link and have no file.
  if v_new ->> 'storage_path' is null then return new; end if;
  if not exists (select 1 from storage.objects o
                  where o.bucket_id = v_bucket and o.name = v_new ->> 'storage_path') then
    raise exception 'That screenshot did not arrive. Send it again';
  end if;
  return new;
end;
$$;
revoke execute on function require_stored_picture() from public, anon, authenticated;

create or replace function keep_mirror_link_only()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.public_url !~ '^https://i\.ibb\.co/[A-Za-z0-9/._%-]{1,200}$' then
    new.public_url := null;
  end if;
  return new;
end;
$$;
revoke execute on function keep_mirror_link_only() from public, anon, authenticated;

do $do$
declare
  r record;
begin
  for r in
    select * from (values
      ('tile_evidence',       'evidence', true),
      ('pet_jar_submissions', 'pet-jar',  true),
      ('snakes_pet_trades',   'evidence', true),
      ('challenge_evidence',  'evidence', false),
      ('buyin_shots',         'evidence', false)
    ) as t(tab, bucket, mirrored)
  loop
    execute format('drop trigger if exists %I on %I', r.tab || '_has_picture', r.tab);
    execute format('create trigger %I before insert on %I for each row
                      execute function require_stored_picture(%L)',
                   r.tab || '_has_picture', r.tab, r.bucket);
    if r.mirrored then
      execute format('drop trigger if exists %I on %I', r.tab || '_mirror_link', r.tab);
      execute format('create trigger %I before insert on %I for each row
                        execute function keep_mirror_link_only()',
                     r.tab || '_mirror_link', r.tab);
    end if;
  end loop;
end;
$do$;

-- A pasted link as challenge proof, from before uploads (20261026140000). The
-- site has not used it since, and it took any address at all.
revoke execute on function challenge_add_evidence(uuid, text, text, text) from public, anon, authenticated;

-- ---- the same picture twice, for the organiser ---------------------------------
--
-- Marked, not refused: one screenshot can honestly show two drops. Storage
-- keeps an MD5 of every file (the eTag), so this compares without opening one.
-- It finds the same file handed in again. It does not find the same moment
-- captured twice, or a picture cropped or saved again.

create or replace function admin_same_pictures(p_game_id uuid)
returns table (row_id text, picture text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  return query
    with shots as (
      select e.id::text as rid, e.storage_path as path
        from tile_evidence e
        join teams tm on tm.id = e.team_id
       where tm.game_id = p_game_id
      union all
      -- Under the id the review screen gives a traded pet.
      select 'pet-' || p.id, p.storage_path
        from snakes_pet_trades p where p.game_id = p_game_id
    ), known as (
      select s.rid, (o.metadata ->> 'eTag') || ':' || (o.metadata ->> 'size') as pic
        from shots s
        join storage.objects o on o.bucket_id = 'evidence' and o.name = s.path
    ), counted as (
      select k.rid, k.pic, count(*) over (partition by k.pic) as n
        from known k where k.pic is not null
    )
    select c.rid, md5(c.pic) from counted c where c.n > 1;
end;
$$;
revoke execute on function admin_same_pictures(uuid) from public, anon;
grant execute on function admin_same_pictures(uuid) to authenticated;

-- ---- sent again, counted once --------------------------------------------------
--
-- Each is its latest version word for word, plus the part that recognises a
-- picture it already has.

create or replace function add_evidence(p_claim_id uuid, p_storage_path text, p_public_url text DEFAULT NULL::text, p_option_id uuid DEFAULT NULL::uuid, p_amount integer DEFAULT NULL::integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path = public
as $$
declare
  v_claim     tile_claims%rowtype;
  v_tile      tiles%rowtype;
  v_game      games%rowtype;
  v_open      boolean;
  v_snakes    boolean;
  v_territory boolean;
  v_place     territory_places%rowtype;
  v_owner     uuid;
  v_team      teams%rowtype;
  v_name      text;
  v_prefix    text;
  v_row       tile_evidence;
  v_have      int;
  v_points    int;
  v_required  int;
  v_result    shot_result;
  v_will_fire boolean;
  v_left      int;
  v_has_opts  boolean;
  v_opt       tile_options%rowtype;
  v_opt_label text;
  v_award     int := 1;
  v_sets      boolean;
  v_refuse    text;
begin
  select * into v_claim from tile_claims where id = p_claim_id for update;
  if not found then raise exception 'No such tile claim'; end if;

  if not acting_for_team(v_claim.team_id) then
    raise exception 'That tile belongs to the other team';
  end if;

  -- The same screenshot sent again, because the first answer never reached the
  -- page: say what came of it, and count nothing. Before the refusals below,
  -- or the send that finished the tile would be told the tile is finished.
  -- The lock above makes two copies arriving together take turns.
  select * into v_row from tile_evidence
   where claim_id = p_claim_id and storage_path = p_storage_path;
  if found then
    select t.required_evidence into v_required from tiles t where t.id = v_claim.tile_id;
    select count(*), coalesce(sum(points), 0) into v_have, v_points
      from tile_evidence where claim_id = p_claim_id;
    return jsonb_build_object(
      'evidence_id',       v_row.id,
      'evidence_count',    v_have,
      'required_evidence', coalesce(v_required, 1),
      'points_awarded',    v_row.points,
      'points_total',      v_points,
      'fired',             v_claim.status = 'fired',
      'result',            v_claim.result,
      'completed',         v_claim.status in ('fired', 'completed'),
      'repeated',          true
    );
  end if;

  if v_claim.status = 'fired' then
    raise exception 'That tile has already been fired';
  end if;
  if v_claim.status = 'completed' then
    raise exception 'Your team has already completed that tile';
  end if;

  select * into v_tile from tiles where id = v_claim.tile_id;
  select * into v_game from games where id = v_tile.game_id;
  -- Bingo and snakes: no slots, nothing fired, and the game must be running.
  v_open   := v_game.mode <> 'battleships';
  v_snakes := v_game.mode = 'snakes';
  v_territory := v_game.mode = 'territory';

  if v_open then
    if v_game.status <> 'active' then
      raise exception 'The game is % — no submissions now', v_game.status;
    end if;
    if v_game.ends_at is not null and now() >= v_game.ends_at then
      raise exception 'Time is up — no more submissions';
    end if;

    -- Snakes: only the tile the team stands on. Locks the team, so a roll or
    -- a punishment cannot move it mid-submission.
    if v_snakes then
      select * into v_team from teams where id = v_claim.team_id for update;
      if v_team.board_tile <> v_tile.position then
        raise exception 'That is not your team''s current tile — you are on tile %',
          v_team.board_tile;
      end if;
    end if;

    -- Territory: a place the team gave up on, or lost, is opened again first.
    if v_territory and v_claim.paused_at is not null then
      raise exception 'Open this place again before adding screenshots';
    end if;
  end if;

  v_prefix := v_tile.game_id || '/' || v_claim.team_id || '/' || v_claim.id || '/';
  if position(v_prefix in p_storage_path) <> 1 then
    raise exception 'That evidence path does not belong to this claim';
  end if;

  select exists (select 1 from tile_options where tile_id = v_tile.id) into v_has_opts;
  v_sets := v_tile.completion in ('one_set', 'each_set');

  if v_tile.completion = 'value' then
    if p_option_id is not null then
      raise exception 'This tile is scored on the value you enter, not on a drop list';
    end if;
    if p_amount is null then
      raise exception 'Say what this drop was worth';
    end if;
    -- Tenths of a million, so this is 0.1m to 1000m. The message is in the
    -- millions the player typed, not in the unit it arrived as.
    if p_amount < 1 or p_amount > 10000 then
      raise exception 'That value must be between 0.1m and 1000m';
    end if;
    v_award := p_amount;

  else
    if p_amount is not null then
      raise exception 'This tile is not scored on a typed value';
    end if;

    if p_option_id is not null then
      if not v_has_opts then
        raise exception 'This tile has no drop options to choose from';
      end if;
      select * into v_opt from tile_options
       where id = p_option_id and tile_id = v_tile.id;
      if not found then raise exception 'That is not one of this tile''s options'; end if;

      v_refuse := evidence_refusal(p_claim_id, p_option_id);
      if v_refuse is not null then raise exception '%', v_refuse; end if;

      v_award     := case when v_sets then 1 else v_opt.points end;
      v_opt_label := v_opt.label;
    elsif v_has_opts then
      raise exception 'Say which drop this screenshot shows';
    end if;
  end if;

  select display_name into v_name from profiles where id = auth.uid();

  insert into tile_evidence (claim_id, team_id, storage_path, uploaded_by,
                             uploaded_by_name, public_url, option_id, points)
  values (p_claim_id, v_claim.team_id, p_storage_path, auth.uid(),
          coalesce(v_name, 'unknown'), nullif(btrim(coalesce(p_public_url, '')), ''),
          p_option_id, v_award)
  returning * into v_row;

  select count(*), coalesce(sum(points), 0)
    into v_have, v_points
    from tile_evidence where claim_id = p_claim_id;

  v_required  := coalesce(v_tile.required_evidence, 1);
  v_will_fire := claim_is_complete(p_claim_id);

  -- Slots are a battleships idea; a bingo line has nothing to count down.
  if not v_open then
    select count(*) into v_left from tile_claims
     where team_id = v_claim.team_id and status = 'active';
    if v_will_fire then v_left := v_left - 1; end if;
  end if;

  insert into game_events (game_id, team_id, type, payload)
  values (v_tile.game_id, v_claim.team_id, 'evidence_submitted',
          jsonb_build_object(
            'claim_id', p_claim_id,
            'position', v_tile.position,
            'tile_name', v_tile.name,
            'uploaded_by_name', coalesce(v_name, 'unknown'),
            'evidence_count', v_have,
            'required_evidence', v_required,
            'tiles_left_to_fire', v_left,
            'image_url', v_row.public_url,
            -- Team-private event (0035), so the option label is safe here and
            -- ONLY here. Never add it to a globally readable event type.
            'option_label', v_opt_label,
            'points_awarded', v_award,
            'points_total', v_points,
            'completion', v_tile.completion::text,
            'weighted', v_has_opts
          ));

  -- Territory: the first screenshot on a place another team holds is public,
  -- so its owner sees the attack coming. Not when it already finishes it: the
  -- capture says so.
  if v_territory and v_have = 1 and not v_will_fire then
    select * into v_place from territory_places where position = v_tile.position;
    v_owner := territory_owner(v_tile.game_id, v_place.key);
    if v_owner is not null and v_owner <> v_claim.team_id then
      insert into game_events (game_id, team_id, type, payload)
      values (v_tile.game_id, v_claim.team_id, 'tile_attacked',
              jsonb_build_object('mode',            'territory',
                                 'place',           v_place.key,
                                 'place_name',      v_place.name,
                                 'owner_team_id',   v_owner,
                                 'owner_team_name', (select name from teams where id = v_owner)));
    end if;
  end if;

  if v_will_fire then
    if v_snakes then
      perform complete_snakes_tile(p_claim_id, false);
    elsif v_territory then
      perform complete_territory_tile(p_claim_id);
    elsif v_game.mode = 'regions' then
      perform complete_regions_tile(p_claim_id);
    elsif v_open then
      perform complete_bingo_tile(p_claim_id);
    else
      v_result := fire_tile(p_claim_id);

      insert into game_events (game_id, team_id, type, payload)
      values (v_tile.game_id, v_claim.team_id, 'slot_freed',
              jsonb_build_object('claim_id', p_claim_id, 'position', v_tile.position));
    end if;
  end if;

  return jsonb_build_object(
    'evidence_id',       v_row.id,
    'evidence_count',    v_have,
    'required_evidence', v_required,
    'points_awarded',    v_award,
    'points_total',      v_points,
    'fired',             v_result is not null,
    'result',            v_result,
    'completed',         v_will_fire
  );
end;
$$;

create or replace function submit_pet_jar(p_game_id uuid, p_storage_path text, p_public_url text DEFAULT NULL::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path = public
as $$
declare
  v_team_id uuid;
  v_name    text;
  v_prefix  text;
  v_row     pet_jar_submissions;
  v_count   smallint;
begin
  v_team_id := my_team_in_game(p_game_id);
  if v_team_id is null then raise exception 'You are not a member of a team in this game'; end if;

  v_prefix := p_game_id || '/' || v_team_id || '/';
  if position(v_prefix in p_storage_path) <> 1 then
    raise exception 'That submission path does not belong to your team';
  end if;

  -- Sent again: the counter as it stands, not one higher.
  perform pg_advisory_xact_lock(hashtextextended('pet-jar:' || p_storage_path, 0));
  select * into v_row from pet_jar_submissions
   where team_id = v_team_id and storage_path = p_storage_path;
  if found then
    select pet_jar_count into v_count from teams where id = v_team_id;
    return jsonb_build_object('submission_id', v_row.id, 'pet_jar_count', v_count, 'repeated', true);
  end if;

  select display_name into v_name from profiles where id = auth.uid();

  insert into pet_jar_submissions (game_id, team_id, storage_path, submitted_by, submitted_by_name, public_url)
  values (p_game_id, v_team_id, p_storage_path, auth.uid(), coalesce(v_name, 'unknown'),
          nullif(btrim(coalesce(p_public_url, '')), ''))
  returning * into v_row;

  update teams set pet_jar_count = pet_jar_count + 1
   where id = v_team_id
   returning pet_jar_count into v_count;

  insert into game_events (game_id, team_id, type, payload)
  values (p_game_id, v_team_id, 'pet_jar_submitted',
          jsonb_build_object(
            'submission_id', v_row.id,
            'submitted_by_name', coalesce(v_name, 'unknown'),
            'pet_jar_count', v_count,
            'image_url', v_row.public_url
          ));

  return jsonb_build_object('submission_id', v_row.id, 'pet_jar_count', v_count);
end;
$$;

create or replace function snakes_trade_pet(p_claim_id uuid, p_storage_path text, p_public_url text DEFAULT NULL::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path = public
as $$
declare
  v_claim tile_claims%rowtype;
  v_tile  tiles%rowtype;
  v_game  games%rowtype;
  v_team  teams%rowtype;
begin
  select * into v_claim from tile_claims where id = p_claim_id for update;
  if not found then raise exception 'That tile is not open for your team'; end if;
  select * into v_tile from tiles where id = v_claim.tile_id;
  select * into v_game from games where id = v_tile.game_id;

  -- Sent again: the rollback was given the first time.
  if acting_for_team(v_claim.team_id)
     and exists (select 1 from snakes_pet_trades
                  where claim_id = v_claim.id and storage_path = p_storage_path) then
    select * into v_team from teams where id = v_claim.team_id;
    return jsonb_build_object('rollbacks_available', v_team.rollbacks_available, 'repeated', true);
  end if;

  if v_game.mode <> 'snakes' then
    raise exception 'Pets are traded for rollbacks in Snakes and Ladders only';
  end if;
  if v_game.status <> 'active' then
    raise exception 'The game is % — no trades now', v_game.status;
  end if;
  if v_game.ends_at is not null and now() >= v_game.ends_at then
    raise exception 'Time is up — no more trades';
  end if;
  if not acting_for_team(v_claim.team_id) then
    raise exception 'That is not your team''s tile';
  end if;

  select * into v_team from teams where id = v_claim.team_id for update;
  if v_team.board_tile <> v_tile.position then
    raise exception 'A pet can only be traded on the tile your team is standing on';
  end if;
  if v_tile.position >= 100 then
    raise exception 'Tile 100 has to be completed — no trading on the finish';
  end if;
  if v_claim.status <> 'active' then
    raise exception 'This tile is already complete';
  end if;
  if p_storage_path is null
     or p_storage_path not like v_game.id || '/' || v_team.id || '/' || v_claim.id || '/%' then
    raise exception 'That screenshot does not belong to this tile';
  end if;
  if exists (select 1 from snakes_pet_trades where claim_id = v_claim.id) then
    raise exception 'Your team already traded a pet on this tile';
  end if;

  insert into snakes_pet_trades (game_id, team_id, claim_id, tile_id, storage_path, public_url, traded_by)
  values (v_game.id, v_team.id, v_claim.id, v_tile.id, p_storage_path,
          nullif(btrim(p_public_url), ''), auth.uid());

  update teams set rollbacks_available = rollbacks_available + 1
   where id = v_team.id
  returning * into v_team;

  insert into game_events (game_id, team_id, type, payload)
  values (v_game.id, v_team.id, 'rollback_gained',
          jsonb_build_object('mode',                'snakes',
                             'reason',              'pet',
                             'amount',              1,
                             'tile',                v_tile.position,
                             'tile_name',           v_tile.name,
                             'claim_id',            v_claim.id,
                             'by',                  auth.uid(),
                             'by_name',             (select display_name from profiles
                                                      where id = auth.uid()),
                             'rollbacks_available', v_team.rollbacks_available));

  return jsonb_build_object('rollbacks_available', v_team.rollbacks_available);
end;
$$;

create or replace function challenge_add_shot(p_game_id uuid, p_phase text, p_storage_path text, p_note text DEFAULT NULL::text)
 returns uuid
 language plpgsql
 security definer
 set search_path = public
as $$
declare
  v_game   games%rowtype;
  v_setup  challenge_setup%rowtype;
  v_entry  challenge_entries%rowtype;
  v_prefix text;
  v_n      int;
  v_id     uuid;
begin
  v_setup := challenge_setup_for(p_game_id);
  select * into v_game from games where id = p_game_id;

  if v_setup.declared_label is null then
    raise exception 'This event has nothing to prove — it is scored from the hiscores';
  end if;
  if p_phase not in ('start', 'finish') then
    raise exception 'A shot is either the start or the finish';
  end if;

  -- Sent again: the row it already has.
  perform pg_advisory_xact_lock(hashtextextended('challenge-shot:' || btrim(p_storage_path), 0));
  select v.id into v_id
    from challenge_evidence v
    join challenge_entries e on e.id = v.entry_id
   where e.game_id = p_game_id and e.profile_id = auth.uid()
     and v.phase = p_phase and v.storage_path = btrim(p_storage_path);
  if found then return v_id; end if;

  if coalesce(btrim(p_storage_path), '') = '' then
    raise exception 'That is not a picture';
  end if;
  if v_game.status <> 'active' then
    raise exception 'The event is % — nothing can be submitted', v_game.status;
  end if;
  if v_game.ends_at is not null and now() >= v_game.ends_at then
    raise exception 'The event is over — submissions closed';
  end if;

  select * into v_entry from challenge_entries
   where game_id = p_game_id and profile_id = auth.uid();
  if not found then raise exception 'You are not in this event'; end if;

  -- Re-derived here, never trusted from the client. The bucket policy lets a
  -- player write anywhere under any entry of their own, so without this they
  -- could upload into one event's folder and register it against another.
  v_prefix := 'challenge/' || p_game_id || '/' || v_entry.id || '/';
  if position(v_prefix in p_storage_path) <> 1 then
    raise exception 'That picture is not filed under this entry';
  end if;

  select count(*) into v_n from challenge_evidence
   where entry_id = v_entry.id and phase = p_phase;
  if v_n >= challenge_max_evidence() then
    raise exception 'That is enough % shots', p_phase;
  end if;

  insert into challenge_evidence (entry_id, phase, storage_path, note)
  values (v_entry.id, p_phase, btrim(p_storage_path),
          nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function buyin_send(p_game_id uuid, p_claimed bigint, p_paid_via text, p_storage_path text, p_note text DEFAULT NULL::text)
 returns uuid
 language plpgsql
 security definer
 set search_path = public
as $$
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

  -- Sent again: the picture is already here, so only what the player typed is
  -- taken over, and only while nobody has looked at it yet.
  if found and exists (select 1 from buyin_shots
                        where payment_id = v_p.id and storage_path = btrim(p_storage_path)) then
    update buyin_payments
       set claimed = p_claimed, paid_via = p_paid_via,
           note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), note)
     where id = v_p.id and status = 'sent';
    return v_p.id;
  end if;

  if v_p.status = 'paid' then
    raise exception 'An organiser has already marked this paid — ask them if something is wrong';
  end if;

  if v_p.id is not null then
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
$$;
