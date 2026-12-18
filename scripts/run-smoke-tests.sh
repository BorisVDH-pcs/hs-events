#!/usr/bin/env bash
# Runs every scripts/*-smoke-test.sql against one database and fails if any
# check in any of them fails.
#
#   scripts/run-smoke-tests.sh postgresql://postgres:postgres@127.0.0.1:54322/postgres
#
# Meant for a THROWAWAY database: CI's own (.github/workflows/db-test.yml), or
# one started with `supabase start`. Each smoke test rolls itself back, so it
# would be safe against the live project too, but that is what the SQL editor
# is for.
#
# Each script ends by raising an error on purpose: that rolls back everything
# it did, and the error text is the report, "N passed, M failed" followed by
# one PASS or FAIL line per check. A script counts as passed only when that
# report is there, says 0 failed, has at least one PASS and did not stop early.
# Anything else is a failure, including a script that broke before it got as far
# as the report (a syntax error, a function that no longer exists).

set -uo pipefail

db_url="${1:-${DB_URL:-}}"
if [ -z "$db_url" ]; then
  echo "usage: $0 <postgres connection URL>   (or set DB_URL)" >&2
  exit 2
fi

here="$(cd "$(dirname "$0")" && pwd)"
shopt -s nullglob
scripts=("$here"/*-smoke-test.sql)
if [ ${#scripts[@]} -eq 0 ]; then
  echo "No *-smoke-test.sql files found in $here" >&2
  exit 2
fi

failed=0
rows=()

for f in "${scripts[@]}"; do
  name="$(basename "$f" .sql)"
  # ON_ERROR_STOP: the deliberate error is the last statement, so stopping at
  # the first error loses nothing; an earlier error stops the run with no
  # report, and that is caught below. psql's exit code is never 0 here, so it
  # is not looked at.
  out="$(psql "$db_url" -X -q -v ON_ERROR_STOP=1 -f "$f" 2>&1)"

  counts="$(printf '%s\n' "$out" | grep -Em1 '^[0-9]+ passed, [0-9]+ failed' || true)"
  passed="$(printf '%s' "$counts" | sed -nE 's/^([0-9]+) passed.*/\1/p')"
  nfailed="$(printf '%s' "$counts" | sed -nE 's/^[0-9]+ passed, ([0-9]+) failed.*/\1/p')"

  verdict=pass
  reason=""
  if ! printf '%s\n' "$out" | grep -q 'this error is deliberate'; then
    verdict=fail; reason="no report: the script broke before it finished"
  elif [ -z "$counts" ]; then
    verdict=fail; reason="report has no pass/fail count"
  elif [ "${nfailed:-1}" != "0" ]; then
    verdict=fail; reason="$nfailed check(s) failed"
  elif [ "${passed:-0}" = "0" ]; then
    verdict=fail; reason="no check passed"
  elif printf '%s\n' "$counts" | grep -q 'stopped early' \
       || printf '%s\n' "$out" | grep -q '^STOPPED at'; then
    verdict=fail; reason="it stopped early"
  fi

  if [ "$verdict" = pass ]; then
    echo "PASS  $name: $passed checks"
    rows+=("| $name | ✓ | $passed | 0 | |")
  else
    failed=1
    echo "FAIL  $name: $reason"
    # The lines that matter first: the failed checks, where it stopped, or
    # psql's own error when the script never got as far as its report.
    printf '%s\n' "$out" | grep -E '^(FAIL  |STOPPED at)|^psql:' | sed 's/^/      /'
    # Then the whole report, folded away in the GitHub log.
    if [ -n "${GITHUB_ACTIONS:-}" ]; then
      echo "::error file=scripts/$name.sql::$name: $reason"
      echo "::group::Full output of $name"
    else
      echo "----- full output of $name -----"
    fi
    printf '%s\n' "$out"
    if [ -n "${GITHUB_ACTIONS:-}" ]; then
      echo "::endgroup::"
    else
      echo "----- end of $name -----"
    fi
    rows+=("| $name | ✗ | ${passed:-?} | ${nfailed:-?} | $reason |")
  fi
done

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### Database smoke tests"
    echo
    echo "| script | result | passed | failed | note |"
    echo "|---|---|---|---|---|"
    printf '%s\n' "${rows[@]}"
  } >> "$GITHUB_STEP_SUMMARY"
fi

exit "$failed"
