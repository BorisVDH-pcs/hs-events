-- ============================================================
-- One word for the people who run an event: "organiser"
-- ============================================================
--
-- The site says "organiser" to players everywhere. These lines still said
-- "admin": three Discord messages, the name used when a removal has no name to
-- show, and two refusals a player can meet. Only the words change.
--
-- "Admins only" stays as it is. Those refusals guard what a moderator, who is
-- an organiser too, may not do, so there the difference is the message.
--
-- The functions are rewritten from what the database holds now rather than
-- copied out again: discord_line and admin_revoke_evidence are long, and this
-- changes a few words of them. A text that is not there stops the migration.

do $do$
declare
  r      record;
  v_def  text;
begin
  for r in
    select * from (values
      ('public.place_fleet(uuid, jsonb)',
       'Only a team captain or an admin may place the fleet',
       'Only a team captain or an organiser may place the fleet'),
      ('public.rename_team(uuid, text)',
       'captain or an admin may rename it',
       'captain or an organiser may rename it'),
      ('public.discord_line(game_events)', 'An admin released', 'An organiser released'),
      ('public.discord_line(game_events)', 'An admin withdrew', 'An organiser withdrew'),
      ('public.admin_revoke_evidence(uuid, boolean)', '''an admin''', '''an organiser'''),
      ('public.admin_revoke_pet_jar(uuid, boolean)', '''an admin''', '''an organiser''')
    ) as t(fn, old, new)
  loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if position(r.old in v_def) = 0 then
      raise exception '% does not say "%"', r.fn, r.old;
    end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end;
$do$;
