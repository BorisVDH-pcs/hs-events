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

# Supabase's own parts (accounts, storage, webhooks) differ a little from one
# version of Supabase to the next, so the copy can name something there that
# this project does not have. Those lines are left out, and named. Something of
# the site's own that is missing is another matter: then the migrations here are
# older than the copy, or somebody made it by hand, and nothing is restored
# until it is named in LEAVE_OUT ("table_a table_b").
#
# A statement ends at a ";" at the end of a line, outside quotes: a text in a
# row can hold line breaks, and lines that look like SQL.
statements='
  BEGIN { n = split(ENVIRON["MISSING"], m, "\n"); for (i = 1; i <= n; i++) if (m[i] != "") skip[m[i]] = 1 }
  !inside {
    name = ""
    if (match($0, /^INSERT INTO "[^"]+"\."[^"]+"/)) name = substr($0, 13, RLENGTH - 12)
    else if (match($0, /^SELECT pg_catalog\.setval\(\047"[^"]+"\."[^"]+"/)) name = substr($0, 27, RLENGTH - 26)
    if (list && name != "") print name
    if ($0 == "" || /^--/) { if (!list) print; next }
  }
  {
    if (!list && !(name in skip)) print
    odd = (odd + gsub(/\047/, "&")) % 2
    inside = odd || !/;$/
  }'
names="$(awk -v list=1 "$statements" "$dir/data.sql" | sort -u)"
missing="" ours=""
while read -r name; do
  [ -n "$name" ] || continue
  [ "$(q -v name="$name" <<< "select to_regclass(:'name') is null")" = t ] || continue
  missing+="$name"$'\n'
  plain="${name//\"/}"
  case "$plain" in
    public.*) [[ " ${LEAVE_OUT:-} " == *" ${plain#public.} "* ]] || { ours+=" ${plain#public.}"; continue; } ;;
  esac
  echo "Left out, this project does not have it: $plain"
done <<< "$names"
if [ -n "$ours" ]; then
  echo "The copy has tables that this project does not:$ours" >&2
  echo "Use the migrations of the day of the copy, or newer. If they were made by hand and may go, name them in LEAVE_OUT (docs/restore.md)." >&2
  exit 1
fi
umask 077
data="$(mktemp)"
trap 'rm -f "$data"' EXIT
MISSING="$missing" awk "$statements" "$dir/data.sql" > "$data"

# What the migrations themselves filled in is in the backup too.
empty="$(q -c "select 'truncate ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' cascade' from pg_tables where schemaname = 'public'")"

q --single-transaction \
  -c "$empty" \
  -c "set session_replication_role = replica" \
  -c "delete from storage.buckets where id in ('evidence', 'pet-jar')" \
  -f "$data" > /dev/null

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
