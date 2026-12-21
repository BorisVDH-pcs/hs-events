#!/usr/bin/env bash
# Hold the website deploy until the live database has the migrations the new
# frontend was built against. Run by deploy.yml's "Wait for database migrations"
# job, before the deploy job publishes.
#
# Why: deploy.yml and db-push.yml both start on the same push to main and never
# waited for each other. Migrations took about 20 seconds and the deploy about
# 40, so the database usually won by luck. Since db-push.yml runs the database
# test first (db-test.yml) it takes a couple of minutes, and the new console
# went live calling functions the database did not have yet.
#
# The rule: deploy once no "Push database migrations" run on main is still
# going, and the newest one that finished succeeded. A newer run counts too,
# because `supabase db push` sends every migration in its checkout, ours
# included. If this push itself changed supabase/migrations, its own run must
# have appeared first -- otherwise a quick build could look and find nothing.
#
# A failed migration run on main blocks every deploy until it is fixed: re-run
# it, or push the fix. That is the point -- the frontend would otherwise be
# live on a database it was not built for. Cancelled runs are skipped: one is
# cancelled when a newer push supersedes it, and the newer run decides.
#
# It fails closed: if GitHub cannot be asked, nothing is published.
#
# Needs: gh, GH_TOKEN with actions:read and contents:read, and
#   REPO    owner/name                  (github.repository)
#   SHA     the commit being deployed   (github.sha)
#   BEFORE  main before this push       (github.event.before; may be empty)
# Optional: POLL (seconds between looks, 15), LIMIT (seconds to wait in all,
# 2400), APPEAR (seconds to wait for this push's own run to show up, 180).
set -euo pipefail

REPO=${REPO:?REPO is required}
SHA=${SHA:?SHA is required}
BEFORE=${BEFORE:-}
POLL=${POLL:-15}
LIMIT=${LIMIT:-2400}
APPEAR=${APPEAR:-180}
WORKFLOW=db-push.yml

# GitHub's API answers an occasional 5xx; three tries, then give up (closed).
api() {
  local _
  for _ in 1 2 3; do
    if gh api "$@"; then return 0; fi
    sleep 5
  done
  echo "::error::Could not ask GitHub whether the migrations are live. Nothing was published; re-run this job." >&2
  return 1
}

# Did this push change supabase/migrations? Unknown (a new branch, a force
# push GitHub cannot compare) counts as no: the in-flight check still holds.
touched=no
if [ -n "$BEFORE" ] && [ "$BEFORE" != 0000000000000000000000000000000000000000 ]; then
  if files=$(api "repos/$REPO/compare/$BEFORE...$SHA" --jq '.files[].filename'); then
    if grep -q '^supabase/migrations/' <<<"$files"; then touched=yes; fi
  else
    exit 1
  fi
fi
echo "This push changes supabase/migrations: $touched"

start=$(date +%s)
while :; do
  elapsed=$(( $(date +%s) - start ))
  # Newest first. One line a run: id, commit, status, conclusion, link.
  runs=$(api "repos/$REPO/actions/workflows/$WORKFLOW/runs?branch=main&per_page=20" \
    --jq '.workflow_runs[] | [.id, .head_sha, .status, (.conclusion // "none"), .html_url] | @tsv') || exit 1

  own=$(awk -F'\t' -v sha="$SHA" '$2 == sha' <<<"$runs")
  going=$(awk -F'\t' '$3 != "completed"' <<<"$runs")

  if [ "$touched" = yes ] && [ -z "$own" ]; then
    if [ "$elapsed" -ge "$APPEAR" ]; then
      echo "::error::This push changes supabase/migrations, but no \"Push database migrations\" run for ${SHA:0:7} appeared in ${APPEAR}s. Nothing was published."
      exit 1
    fi
    echo "Waiting for the migration run for ${SHA:0:7} to start (${elapsed}s)"
  elif [ -n "$going" ]; then
    if [ "$elapsed" -ge "$LIMIT" ]; then
      echo "::error::Migrations still running after ${LIMIT}s. Nothing was published; re-run this job once they finish."
      awk -F'\t' '{ print "  still going: " $5 }' <<<"$going"
      exit 1
    fi
    echo "Waiting for $(wc -l <<<"$going") migration run(s) to finish (${elapsed}s):"
    awk -F'\t' '{ print "  " $3 ": " $5 }' <<<"$going"
  else
    break
  fi
  sleep "$POLL"
done

decisive=$(awk -F'\t' '$4 != "cancelled" && $4 != "skipped"' <<<"$runs" | head -n 1)
if [ -z "$decisive" ]; then
  echo "No migration runs on main to wait for. Deploying."
  exit 0
fi
IFS=$'\t' read -r _ run_sha _ conclusion url <<<"$decisive"
if [ "$conclusion" != success ]; then
  echo "::error::The latest migration run on main (${run_sha:0:7}) ended \"$conclusion\": $url. The live database may not have what this frontend needs, so nothing was published. Re-run that run or push a fix, then re-run this job."
  exit 1
fi
echo "Migrations are live (latest run, ${run_sha:0:7}: $url). Deploying."
