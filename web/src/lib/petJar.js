// Pet jar submissions: proof of a pet or jar drop, earning one tile preview.
//
// A sibling of evidence.js, not a reuse of it — a submission here isn't proof
// against a claimed tile, it's the resource that earns the preview currency
// (see supabase/migrations/0039_pet_jar.sql). Same two-step order as evidence:
// storage first, then submit_pet_jar() registers the row, because the RPC
// checks the path belongs to the team and refuses a row whose file isn't there.

import { supabase } from './supabase.js';
import { downscale, extFor } from './evidence.js';
import { uploadToImgbb } from './imgbb.js';
import { assertWritable } from './viewOnly.js';
import { registerOnce, storeOnce } from './sendOnce.js';

export const BUCKET = 'pet-jar';

/** Signed URLs for private pet-jar objects, keyed by path. Same as evidence.js's. */
export async function petJarSignedUrls(paths, expiresIn = 3600) {
  if (!paths.length) return {};
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrls(paths, expiresIn);
  if (error) throw new Error(error.message);

  const out = {};
  for (const row of data ?? []) {
    if (row.signedUrl) out[row.path] = row.signedUrl;
  }
  return out;
}

/** Upload one pet/jar screenshot and credit the team's pet jar counter. */
export async function uploadPetJar({ gameId, teamId, file }) {
  // First: the file reaches storage and the imgbb mirror before any RPC runs.
  assertWritable();
  if (!file.type.startsWith('image/')) {
    throw new Error(`${file.name || 'That file'} is not an image.`);
  }

  // The mirror is a public copy for the Discord message to embed. Best effort:
  // it never blocks the submission — see lib/imgbb.js. Safe to try again after
  // a lost connection — see lib/sendOnce.js.
  const { path, link } = await storeOnce(file, {
    folder: `${gameId}/${teamId}`,
    bucket: supabase.storage.from(BUCKET),
    prepare: downscale,
    extFor,
    mirror: uploadToImgbb,
  });
  return registerOnce(file, supabase.rpc('submit_pet_jar', {
    p_game_id: gameId,
    p_storage_path: path,
    p_public_url: link,
  }));
}
