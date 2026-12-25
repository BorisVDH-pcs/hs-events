#!/usr/bin/env bash
# Puts a nightly backup (.github/workflows/db-backup.yml) into an EMPTY
# Supabase project. docs/restore.md says when and how.
#
#   scripts/restore-backup.sh <database URL> <folder with data.sql>
#
# It wants a project that has had this repository's migrations, and takes only
# the data from the backup. The backup's schema.sql is not enough by itself:
# it leaves out what the site added to Supabase's own parts, and a project made
# from it looks right but takes no uploads (the storage rules are missing),
# makes no profile for a new account, and starts and ends no event by the
# clock. The migrations bring all of that.
#
# It refuses a project that already has an account in it, so it cannot be let
# loose on the live one by mistake. Everything happens in one transaction: it
# all goes in, or nothing does. It prints how many rows went into how many
# tables, and never what is in them.

set -euo pipefail

db="${1:-}"; dir="${2:-}"
if [ -z "$db" ] || [ ! -s "$dir/data.sql" ]; then
  echo "usage: $0 <database URL> <folder with data.sql>" >&2
  exit 2
fi
# HIDE_DETAILS=1 keeps the rows out of any error message: for a log others can
# read (.github/workflows/restore-practice.yml).
hide=(); [ -n "${HIDE_DETAILS:-}" ] && hide=(-v VERBOSITY=sqlstate)
q() { psql "$db" -X -q -At -v ON_ERROR_STOP=1 "${hide[@]}" "$@"; }

if [ "$(q -c "select to_regclass('public.games') is not null and to_regclass('supabase_migrations.schema_migrations') is not null")" != t ]; then
  echo "This project does not have the site's migrations yet. Run 'supabase db push' first (docs/restore.md)." >&2
  exit 1
fi
if [ "$(q -c 'select exists (select 1 from auth.users)')" = t ]; then
  echo "This project already has accounts in it. A backup only goes into an empty one." >&2
  exit 1
fi

# What the migrations themselves filled in is in the backup too.
empty="$(q -c "select 'truncate ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' cascade' from pg_tables where schemaname = 'public'")"

q --single-transaction \
  -c "$empty" \
  -c "set session_replication_role = replica" \
  -c "delete from storage.buckets where id in ('evidence', 'pet-jar')" \
  -f "$dir/data.sql" > /dev/null

# Rows arrived without their triggers and foreign keys being looked at, as in
# any restore. So look now: a row that points at nothing means a bad copy.
q > /dev/null <<'SQL'
do $$
declare r record; v_bad bigint; v_list text := '';
begin
  for r in
    select c.conrelid::regclass::text as tab, c.confrelid::regclass::text as ref, c.conname,
           string_agg(format('a.%I = b.%I', x.attname, y.attname), ' and ') as same,
           string_agg(format('a.%I is not null', x.attname), ' and ') as filled
      from pg_constraint c
      cross join lateral unnest(c.conkey, c.confkey) k(a, b)
      join pg_attribute x on x.attrelid = c.conrelid and x.attnum = k.a
      join pg_attribute y on y.attrelid = c.confrelid and y.attnum = k.b
     where c.contype = 'f' and c.connamespace = 'public'::regnamespace
     group by 1, 2, 3
  loop
    execute format('select count(*) from %s a where %s and not exists (select 1 from %s b where %s)',
                   r.tab, r.filled, r.ref, r.same) into v_bad;
    if v_bad > 0 then v_list := v_list || format(E'\n  %s: %s row(s) point at nothing (%s)', r.tab, v_bad, r.conname); end if;
  end loop;
  if v_list <> '' then raise exception 'The backup is not whole:%', v_list; end if;
end;
$$;
SQL

if [ "$(q -c 'select exists (select 1 from auth.users) and not exists (select 1 from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id))')" != t ]; then
  echo "There are no accounts in this backup, or accounts without a profile." >&2
  exit 1
fi

q <<'SQL'
set client_min_messages = error;
analyze;
select 'Restored ' || sum(n_live_tup) || ' rows into ' || count(*) filter (where n_live_tup > 0) || ' tables.'
  from pg_stat_all_tables where schemaname in ('public', 'auth', 'storage');
SQL
