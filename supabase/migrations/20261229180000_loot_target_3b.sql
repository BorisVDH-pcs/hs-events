-- A loot tile may ask for up to 3000m (3B); it was 1000m (Boris, 2026-12-29:
-- a 1.5B tile has to add up its drops like the smaller ones do).
--
-- Only the target. One screenshot still counts for 1000m at most, which is
-- tile_evidence's own check and add_evidence's. A target is in tenths of a
-- million (20260913040000_value_in_tenths.sql), so 3000m is 30000: the most
-- that fits the smallint column in a round number.

alter table tiles            drop constraint tiles_required_evidence_check;
alter table tile_library     drop constraint tile_library_required_evidence_check;
alter table tile_submissions drop constraint tile_submissions_required_evidence_check;
alter table tiles            add constraint tiles_required_evidence_check
  check (required_evidence between 1 and 30000);
alter table tile_library     add constraint tile_library_required_evidence_check
  check (required_evidence between 1 and 30000);
alter table tile_submissions add constraint tile_submissions_required_evidence_check
  check (required_evidence between 1 and 30000);

-- The three functions that save a target each cut it off at the old ceiling.
-- Patched in place: create or replace keeps their grants.
do $patch$
declare
  v_old constant text := 'case when v_completion = ''value'' then 10000 else 1000 end';
  v_new constant text := 'case when v_completion = ''value'' then 30000 else 1000 end';
  v_fn  regprocedure;
  v_def text;
begin
  for v_fn in
    select p.oid::regprocedure from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('admin_set_tile', 'admin_save_library_tile', 'tile_submission_fields')
  loop
    v_def := replace(pg_get_functiondef(v_fn), E'\r', '');
    -- One of the three may have an older overload without a ceiling of its own.
    continue when strpos(v_def, v_old) = 0;
    execute replace(v_def, v_old, v_new);
  end loop;

  if (select count(distinct p.proname) from pg_proc p
       where p.pronamespace = 'public'::regnamespace
         and strpos(p.prosrc, v_new) > 0) <> 3 then
    raise exception 'loot target: not all three functions were patched';
  end if;
end $patch$;
