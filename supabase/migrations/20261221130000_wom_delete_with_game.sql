-- ============================================================
-- Deleting a challenge deletes its Wise Old Man competition, and says so
-- ============================================================
--
-- Deleting an event here has left its competition on wiseoldman.net for good:
-- admin_delete_game is `delete from games`, challenge_wom goes with it by
-- cascade, and the verification code -- which WOM issues once, and which it
-- asks for before it deletes anything -- goes with that.
--
-- 20261026170000 sent WOM the delete first and was taken out a day later by
-- 20261026180000, because "Test TFA" was deleted and its competition, 162883,
-- was still there. That test could not have passed: 162883 is the competition
-- whose create reply was lost on 2026-10-25, so this site never had its code
-- (docs/challenge-mode.md, "Why it was taken out once"). The idea
-- was never tried on a competition we held the code for.
--
-- This is the same idea, with the part that was missing: a record of each
-- delete that outlives the game, and WOM's answer read back into it. The 170000
-- version queued the request and kept nothing it could check, so "it did not
-- work" could only ever be guessed at from WOM's side.
--
-- WHAT HAPPENS NOW
--   * admin_delete_game queues DELETE /competitions/:id with the code in the
--     body, then deletes the game, in one transaction. pg_net sends nothing
--     until that commits, so a delete that fails here never reaches WOM.
--   * The request, the competition and the code go into
--     challenge_wom_deletions, which is not tied to games and so survives.
--   * admin_wom_deletions() reads WOM's answer out of net._http_response the
--     next time an organiser opens the console. Deleted (or already gone):
--     the code is cleared, there is nothing left to use it for. Refused, or
--     no answer: the code stays, so the organiser can try again or delete it
--     on wiseoldman.net by hand.
--   * A competition linked by hand without its code is left alone: there is
--     nothing to send.
--
-- WHAT IT DOES NOT DO
--   * Ending a challenge deletes nothing. The competition is the public record
--     of the result; only deleting the event here takes it down.
--   * A create request still unanswered when the event is deleted is not
--     followed up: the console's delete dialog says so before it deletes.
--   * pg_net keeps a reply for six hours (pg_net.ttl). A delete nobody looks at
--     for longer is recorded as "no answer", with the code kept.
--
-- WOM'S ANSWERS, checked against the live API on 2026-12-21 with one throwaway
-- competition (171375, made for the check and deleted by it), each request
-- sent exactly as pg_net sends this one: DELETE /v2/competitions/:id,
-- Content-Type application/json, {"verificationCode": "..."} as the body.
--   right code   200 {"message": "Successfully deleted competition: <title>"}
--   then GET     404 {"code": "COMPETITION_NOT_FOUND", ...}
--   again        404, the same                      -> read as already gone
--   wrong code   403 {"code": "INCORRECT_VERIFICATION_CODE",
--                     "message": "Incorrect verification code"} -> refused
--   no body      400 {"code": "MISSING_VERIFICATION_CODE", ...}
-- pg_net's half was checked against a stand-in on the local stack: it does
-- send a body with a DELETE, and those answers come back here as deleted,
-- refused and already gone; a server that cannot be reached, as no answer.

-- pg_net grew the body parameter on http_delete late, and WOM wants the code in
-- the body. A missing signature should fail the deploy, not the first deletion.
do $guard$
begin
  if to_regprocedure('net.http_delete(text, jsonb, jsonb, integer, jsonb)') is null then
    raise exception
      'pg_net''s http_delete does not take a body on this database, so a competition cannot be deleted';
  end if;
end
$guard$;

-- ============================================================
-- 1. The record that outlives the game
-- ============================================================
--
-- CREDENTIALS. It keeps the verification code, on purpose and only for as long
-- as it may still be needed: until WOM confirms the competition is gone, or an
-- organiser sets the row aside. Without it, a refused delete would leave a
-- competition you can see and cannot touch -- the very thing this exists to
-- end. Locked like challenge_wom: RLS on, no policies, nothing granted.
create table challenge_wom_deletions (
  request_id        bigint      primary key,   -- the latest attempt's pg_net id
  competition_id    bigint      not null,
  verification_code text,                      -- null once it is no longer needed
  -- Loose references, deliberately not foreign keys: the game is deleted in
  -- the same transaction, and the whole point is to outlive it.
  game_id           uuid        not null,
  game_name         text,
  requested_by      uuid        references profiles(id) on delete set null,
  requested_at      timestamptz not null default now(),
  attempts          int         not null default 1,
  answered_at       timestamptz,
  status_code       int,
  outcome           text        check (outcome in ('deleted', 'already_gone', 'refused', 'no_answer')),
  detail            text,
  set_aside_at      timestamptz,
  set_aside_by      uuid        references profiles(id) on delete set null
);

comment on table challenge_wom_deletions is
  'Wise Old Man competitions this site asked to delete as their event was deleted, with WOM''s answer. CREDENTIALS: keeps the verification code until WOM confirms the delete or an organiser sets the row aside. RLS on, no policies.';

alter table challenge_wom_deletions enable row level security;
revoke all on challenge_wom_deletions from public, anon, authenticated;

-- ============================================================
-- 2. Asking WOM
-- ============================================================

-- The one request, in the one shape, for the first try and every retry.
create or replace function challenge_wom_send_delete(p_competition_id bigint, p_code text)
returns bigint
language sql
security definer set search_path = public as $fn$
  select net.http_delete(
    url     := challenge_wom_base() || '/competitions/' || p_competition_id,
    body    := jsonb_build_object('verificationCode', p_code),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    -- See 20261026130200: pg_net defaults to five seconds, and WOM needs more.
    timeout_milliseconds := challenge_wom_timeout());
$fn$;

revoke execute on function challenge_wom_send_delete(bigint, text) from public, anon, authenticated;

-- Called by admin_delete_game before the game goes. Must run first: after the
-- cascade there is no code left to send.
create or replace function challenge_wom_destroy(p_game_id uuid)
returns bigint
language plpgsql
security definer set search_path = public as $fn$
declare
  v_wom  challenge_wom%rowtype;
  v_req  bigint;
begin
  select * into v_wom from challenge_wom where game_id = p_game_id;
  -- No competition: every board mode, and a challenge that never made one.
  if not found then return null; end if;
  -- Linked by hand without its code: WOM would only refuse.
  if coalesce(btrim(v_wom.verification_code), '') = '' then return null; end if;

  v_req := challenge_wom_send_delete(v_wom.competition_id, v_wom.verification_code);

  insert into challenge_wom_deletions
    (request_id, competition_id, verification_code, game_id, game_name, requested_by)
  values (v_req, v_wom.competition_id, v_wom.verification_code, p_game_id,
          (select name from games where id = p_game_id), auth.uid());

  return v_req;
end;
$fn$;

revoke execute on function challenge_wom_destroy(uuid) from public, anon, authenticated;

-- ============================================================
-- 3. admin_delete_game, WOM first
-- ============================================================
--
-- Patched in place, as the moderator sweep and 20261221120000 did, so its guard
-- -- may_manage_game since the sweep -- is carried through untouched. The
-- 170000 version wrote the function out from an old copy and put "Admins only"
-- back without anybody noticing; this one cannot.

do $patch$
declare
  v_def text;
  v_n   int;
  v_fn  constant text := 'admin_delete_game(uuid)';
  v_pat constant text := 'delete from games where id = p_game_id;';
  v_rep constant text :=
    'perform challenge_wom_destroy(p_game_id);   -- before the cascade takes the code' || E'\n  '
    || 'delete from games where id = p_game_id;';
begin
  v_def := pg_get_functiondef(v_fn::regprocedure);
  select count(*) into v_n from regexp_matches(v_def, v_pat, 'g');
  if v_n <> 1 then
    raise exception 'nothing patched -- %: its anchor matched % times, expected 1', v_fn, v_n;
  end if;
  if v_def !~ 'may_manage_game\(p_game_id\)' then
    raise exception 'nothing patched -- % has lost its moderator guard again', v_fn;
  end if;

  execute replace(v_def, v_pat, v_rep);
end
$patch$;

-- ============================================================
-- 4. Reading WOM's answer
-- ============================================================

create or replace function challenge_wom_deletions_read()
returns void
language plpgsql
security definer set search_path = public as $fn$
declare
  r     challenge_wom_deletions%rowtype;
  v_res record;
  v_msg text;
begin
  for r in
    select * from challenge_wom_deletions
     where answered_at is null and set_aside_at is null
     for update skip locked
  loop
    select status_code, content, timed_out, error_msg into v_res
      from net._http_response where id = r.request_id;

    if not found then
      -- Still in flight, or answered so long ago that pg_net has let it go.
      if r.requested_at < now() - interval '6 hours' then
        update challenge_wom_deletions
           set answered_at = now(), outcome = 'no_answer',
               detail = 'No answer was recorded'
         where request_id = r.request_id;
      end if;
      continue;
    end if;

    begin
      v_msg := (v_res.content::jsonb) ->> 'message';
    exception when others then
      v_msg := null;   -- not JSON: a gateway page, say
    end;

    update challenge_wom_deletions
       set answered_at = now(),
           status_code = v_res.status_code,
           outcome = case
             when v_res.status_code between 200 and 299 then 'deleted'
             when v_res.status_code = 404 then 'already_gone'
             when v_res.status_code is null or coalesce(v_res.timed_out, false) then 'no_answer'
             else 'refused' end,
           detail = coalesce(v_msg, v_res.error_msg, left(v_res.content, 200)),
           -- Gone from WOM, one way or the other: the code has nothing left
           -- to open, so it is not kept a moment longer.
           verification_code = case
             when v_res.status_code between 200 and 299 or v_res.status_code = 404 then null
             else verification_code end
     where request_id = r.request_id;
  end loop;
end;
$fn$;

revoke execute on function challenge_wom_deletions_read() from public, anon, authenticated;

-- ============================================================
-- 5. What the console calls
-- ============================================================
--
-- The game is gone, so may_manage_game has nothing to look at. Whoever may run
-- challenges -- admins, and challenge moderators -- may see these.

-- Everything still waiting, refused or unanswered, and anything settled in the
-- last day so a delete can be seen to have worked. Never the code.
create or replace function admin_wom_deletions()
returns jsonb
language plpgsql
security definer set search_path = public as $fn$
begin
  if not may_run_mode('challenge') then raise exception 'Not a mode you run'; end if;
  perform challenge_wom_deletions_read();

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'request_id',     d.request_id,
             'competition_id', d.competition_id,
             'game_name',      d.game_name,
             'requested_at',   d.requested_at,
             'requested_by',   p.display_name,
             'attempts',       d.attempts,
             'answered_at',    d.answered_at,
             'status_code',    d.status_code,
             'outcome',        d.outcome,
             'detail',         d.detail,
             'has_code',       d.verification_code is not null)
           order by d.requested_at desc)
      from challenge_wom_deletions d
      left join profiles p on p.id = d.requested_by
     where d.set_aside_at is null
       and (d.outcome is null
            or d.outcome in ('refused', 'no_answer')
            or d.answered_at > now() - interval '1 day')), '[]'::jsonb);
end;
$fn$;

-- The code, for deleting the competition by hand. One row, on request.
create or replace function admin_wom_deletion_code(p_request_id bigint)
returns text
language plpgsql
security definer set search_path = public as $fn$
declare
  v_code text;
begin
  if not may_run_mode('challenge') then raise exception 'Not a mode you run'; end if;
  select verification_code into v_code from challenge_wom_deletions where request_id = p_request_id;
  if not found then raise exception 'No such delete'; end if;
  return v_code;
end;
$fn$;

-- Ask again, with the code kept for it. The row follows the new request.
create or replace function admin_wom_deletion_retry(p_request_id bigint)
returns bigint
language plpgsql
security definer set search_path = public as $fn$
declare
  r     challenge_wom_deletions%rowtype;
  v_req bigint;
begin
  if not may_run_mode('challenge') then raise exception 'Not a mode you run'; end if;
  perform challenge_wom_deletions_read();

  select * into r from challenge_wom_deletions where request_id = p_request_id for update;
  if not found then raise exception 'No such delete'; end if;
  if r.set_aside_at is not null then raise exception 'That delete has been set aside'; end if;
  if r.outcome in ('deleted', 'already_gone') then
    raise exception 'That competition is already gone from Wise Old Man';
  end if;
  if r.outcome is null then raise exception 'Wise Old Man has not answered that one yet'; end if;
  if r.verification_code is null then raise exception 'There is no code left to send'; end if;

  v_req := challenge_wom_send_delete(r.competition_id, r.verification_code);

  update challenge_wom_deletions
     set request_id = v_req, requested_at = now(), requested_by = auth.uid(),
         attempts = attempts + 1,
         answered_at = null, status_code = null, outcome = null, detail = null
   where request_id = p_request_id;

  return v_req;
end;
$fn$;

-- Done with it: deleted by hand on wiseoldman.net, or to be kept there after
-- all. The code is dropped with it.
create or replace function admin_wom_deletion_set_aside(p_request_id bigint)
returns void
language plpgsql
security definer set search_path = public as $fn$
begin
  if not may_run_mode('challenge') then raise exception 'Not a mode you run'; end if;
  update challenge_wom_deletions
     set set_aside_at = now(), set_aside_by = auth.uid(), verification_code = null
   where request_id = p_request_id;
  if not found then raise exception 'No such delete'; end if;
end;
$fn$;

revoke execute on function admin_wom_deletions()                 from public, anon;
revoke execute on function admin_wom_deletion_code(bigint)       from public, anon;
revoke execute on function admin_wom_deletion_retry(bigint)      from public, anon;
revoke execute on function admin_wom_deletion_set_aside(bigint)  from public, anon;
grant  execute on function admin_wom_deletions()                 to authenticated;
grant  execute on function admin_wom_deletion_code(bigint)       to authenticated;
grant  execute on function admin_wom_deletion_retry(bigint)      to authenticated;
grant  execute on function admin_wom_deletion_set_aside(bigint)  to authenticated;

comment on function admin_wom_deletion_code(bigint) is
  'CREDENTIALS: returns a kept WOM verification code. Admins and challenge moderators only.';
