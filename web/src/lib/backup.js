/** How old the last backup of the database is, for the console's Health page. */
import { REPO_URL } from './site.js';

const WORKFLOW = `${REPO_URL.replace('https://github.com/', 'https://api.github.com/repos/')}/actions/workflows/db-backup.yml`;
export const BACKUP_PAGE = `${REPO_URL}/actions/workflows/db-backup.yml`;

// The backup runs every night, and GitHub may start it hours late.
export const BACKUP_LATE_MS = 36 * 60 * 60 * 1000;

/**
 * How the nightly backup stands, from GitHub itself: it runs there, and what
 * it says also covers the nights it never started. The repository is public,
 * so no sign-in is needed.
 *
 * Answers { at, on, failing }: the last good copy, whether the schedule is
 * switched on, and whether the latest run failed.
 */
export async function backupState(get = globalThis.fetch) {
  const read = async (url) => {
    const res = await get(url, { headers: { accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error('GitHub did not say how the backup stands. Try again later.');
    return res.json();
  };
  const [flow, good, last] = await Promise.all([
    read(WORKFLOW),
    read(`${WORKFLOW}/runs?status=success&per_page=1`),
    read(`${WORKFLOW}/runs?status=completed&per_page=1`),
  ]);
  return {
    on: flow.state === 'active',
    at: good.workflow_runs?.[0]?.updated_at ?? null,
    failing: last.workflow_runs?.[0]?.conclusion === 'failure',
  };
}

/** The state in words, and whether it needs somebody. */
export function backupText({ at, on, failing }, now = Date.now()) {
  if (!at) return { ok: false, text: 'There is no backup yet.' };
  const hours = Math.floor((now - Date.parse(at)) / 3600000);
  const age = hours < 1 ? 'less than an hour' : hours < 48 ? `${hours} hour${hours === 1 ? '' : 's'}`
    : `${Math.floor(hours / 24)} days`;
  if (!on) return { ok: false, text: `The nightly backup is switched off. The last copy is ${age} old.` };
  if (failing) return { ok: false, text: `The last backup failed. The last good copy is ${age} old.` };
  if (now - Date.parse(at) > BACKUP_LATE_MS) return { ok: false, text: `The last copy is ${age} old. There should be one every night.` };
  return { ok: true, text: `The last copy is ${age} old.` };
}
