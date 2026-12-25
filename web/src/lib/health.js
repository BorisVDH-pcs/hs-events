/**
 * What the console's Health page asks the database: storage, and the errors
 * players ran into (supabase/migrations/20261225140100). The backup's age
 * comes from elsewhere: lib/backup.js.
 */
import { supabase } from './supabase.js';

// Supabase's free plan: 1 GB of files.
export const STORAGE_LIMIT = 1024 ** 3;

const ask = async (name, args) => {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
};

export const storageUsage = async () => (await ask('admin_storage_usage')) ?? [];
export const clientErrors = async () => (await ask('admin_client_errors')) ?? [];
export const clearClientErrors = (id = null) => ask('admin_clear_client_errors', { p_id: id });

/** 1234567 -> "1.2 MB" */
export function sizeText(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${Math.ceil(n / 1024)} KB`;
}

/**
 * Deletes every file of one finished event, or (null) of all deleted events.
 * A hundred at a time through the Storage API, which removes the file and its
 * row together. Stopped half-way, by a closed tab or a dropped connection, it
 * goes on where it was when it is started again.
 */
export async function clearFiles(gameId, onProgress = () => {}) {
  let done = 0;
  for (;;) {
    const files = (await ask('admin_old_files', { p_game_id: gameId, p_limit: 100 })) ?? [];
    if (files.length === 0) break;
    for (const bucket of new Set(files.map((f) => f.bucket))) {
      const paths = files.filter((f) => f.bucket === bucket).map((f) => f.path);
      const { data, error } = await supabase.storage.from(bucket).remove(paths);
      if (error) throw new Error(error.message);
      // Refused files are left out of the answer rather than reported: without
      // this the loop would ask for the same hundred for ever.
      if (!data?.length) throw new Error('Storage would not delete these files.');
      done += data.length;
    }
    onProgress(done);
  }
  return done;
}
