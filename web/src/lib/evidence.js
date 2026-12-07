// Evidence uploads: a screenshot proving a tile's task was done.
//
// Two steps, in this order: the file goes to the private `evidence` bucket,
// then add_evidence() registers the row. Storage first because the RPC checks
// that the path belongs to the claim — registering a row for a file that is not
// there yet would be a lie the database cannot catch. The cost is that a failed
// registration leaves an orphaned object; it is unreachable (nothing points at
// it) and an organiser can sweep the bucket after the event.
//
// See supabase/migrations/0021_evidence.sql.

import { supabase, waitingDropChoose, waitingDropOpen } from './supabase.js';
import { uploadToImgbb } from './imgbb.js';
import { assertWritable } from './viewOnly.js';

export const BUCKET = 'evidence';

// A phone screenshot is 3-8 MB. Two teams x 100 tiles x several pieces each at
// that size would run past Supabase's 1 GB free tier before the event finished,
// so everything is re-encoded before it leaves the browser. 1600px keeps an
// OSRS interface legible — the point is reading a drop, not pixel-peeping.
const MAX_EDGE = 1600;
const QUALITY = 0.82;

// What the buckets accept, and their per-file cap (0021, 0039). Only matters
// when downscale() has to hand back the original file untouched.
const ACCEPTED = ['image/webp', 'image/png', 'image/jpeg'];
const MAX_BYTES = 3 * 1024 * 1024;

/** Storage path extension for an uploaded blob's type. */
export function extFor(type) {
  if (type === 'image/webp') return 'webp';
  if (type === 'image/png') return 'png';
  return 'jpg';
}

/**
 * Re-encode to WebP at no more than MAX_EDGE on the long side.
 *
 * On some machines the canvas silently produces an empty image: a bad GPU
 * driver makes the hardware-accelerated readback return blank pixels, in every
 * browser at once, with no error. That player's evidence then uploads as a
 * blank square while the same file posted to Discord looks fine. Two defences:
 * `willReadFrequently` asks for a CPU-backed canvas, which skips the GPU path
 * entirely, and the result is decoded again and checked — if it still comes
 * out blank, the original file is uploaded instead of the re-encode.
 */
export async function downscale(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  let blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, 'image/webp', QUALITY)
  );
  // Safari only got canvas WebP in 14; fall back rather than fail the upload.
  if (!blob) {
    blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
  }

  if (blob && !(await looksBlank(blob))) return blob;

  // The re-encode is broken on this machine; the original is the only honest
  // copy left. It skips the size saving, so it has to fit the bucket as-is.
  if (!ACCEPTED.includes(file.type)) {
    throw new Error('This browser could not process that image. Try saving it as a PNG or JPG.');
  }
  if (file.size > MAX_BYTES) {
    throw new Error(
      'This browser could not shrink that image, and it is too large to upload as-is ' +
      '(3 MB max). Try cropping it, or saving it as a JPG.'
    );
  }
  return file;
}

/**
 * Whether an encoded image is empty: fully transparent, or one flat colour.
 * No real OSRS screenshot is either, so a false positive only costs the size
 * saving, never the upload.
 */
async function looksBlank(blob) {
  try {
    const bitmap = await createImageBitmap(blob);
    const size = 64;
    const check = document.createElement('canvas');
    check.width = size;
    check.height = size;
    const ctx = check.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, size, size);
    bitmap.close?.();

    const px = ctx.getImageData(0, 0, size, size).data;
    for (let i = 4; i < px.length; i += 4) {
      if (px[i] !== px[0] || px[i + 1] !== px[1] || px[i + 2] !== px[2] || px[i + 3] !== px[3]) {
        return false;
      }
    }
    // Every pixel identical — blank whether it is transparent or a flat fill.
    return true;
  } catch {
    // Could not even decode what we just encoded: treat it as broken.
    return true;
  }
}

/**
 * Upload one file as evidence for a claim.
 *
 * `optionId` names which of the tile's drops this screenshot shows, for tiles
 * priced in points rather than counted in screenshots. The points it is worth
 * are looked up server-side from the option, never sent from here — a client
 * that could name its own score would not be a score.
 *
 * `amount` is the one exception, and only for a tile whose rule is `value`
 * (0049): tiles asking for an amount of GP cannot price every item in the game,
 * so the submitter types what the drop was worth and the organiser checks it
 * against the screenshot. add_evidence refuses a typed amount on any other
 * rule, so this cannot become a way to score an ordinary tile.
 *
 * The path is ids only — `{game}/{team}/{claim}/{uuid}` — never the tile name
 * or its icon slug. A filename is visible in the network log, and the tile's
 * identity is secret #2 (see architecture.md). add_evidence() re-derives this
 * same prefix server-side and rejects anything that does not match, so a
 * tampered path buys nothing.
 */
export async function uploadEvidence({ gameId, teamId, claimId, file, optionId = null, amount = null }) {
  // First: the file reaches storage and the imgbb mirror before any RPC runs.
  const { path, publicUrl } = await storeImage({ gameId, teamId, claimId, file });

  const { data, error } = await supabase.rpc('add_evidence', {
    p_claim_id: claimId,
    p_storage_path: path,
    p_public_url: publicUrl,
    // Which drop this screenshot shows, on a tile whose drops are worth
    // different amounts (0046). Null on an unweighted tile, where every
    // screenshot is worth one point; add_evidence refuses the mismatch either
    // way, so this is never the only thing deciding the score.
    p_option_id: optionId,
    // What the drop was worth, on a tile scored by a typed value rather than a
    // drop list (0049). Null everywhere else, and add_evidence refuses a tile
    // that gets one it did not ask for -- or none when it did.
    p_amount: amount,
  });
  if (error) throw new Error(error.message);
  return data;
}

/**
 * A drop Dink sent that two of the team's tiles want, handed in for the tile
 * the player chose (components/WaitingDrops.jsx; Boris, 2026-11-21).
 *
 * Three steps, the same order as an upload: the tile is opened, the file is
 * put in its claim's folder, then the row. The file is not uploaded from this
 * browser: Dink's own screenshot, kept in the team's folder while it waited,
 * is copied there by Storage, under the player's own sign-in, so the bucket's
 * rules are the ones every upload meets. The database then checks the copy
 * has the eTag and size of Dink's file, so a picture of the player's own
 * cannot be handed in in its place, and hands it in as the player who got
 * the drop, as Dink would have.
 *
 * No imgbb mirror: a plugin's drop has none either.
 */
export async function handInWaitingDrop({ waitingId, tileId, optionId }) {
  assertWritable();
  const opened = await waitingDropOpen(waitingId, tileId, optionId);
  // Where to copy it is the database's choice, written down there, so a copy
  // that is never handed in is found and removed later (plugin_drops.sql, 6d).
  const to = opened.copy_path;
  const { error } = await supabase.storage.from(BUCKET).copy(opened.from_path, to);
  if (error) throw new Error(error.message);
  return waitingDropChoose(waitingId, tileId, optionId, to);
}

/**
 * A challenge screenshot: the file first, then the row, same as above.
 *
 * ITS OWN FOLDER, not the one a tile uses. The bucket's original policies gate
 * on the team segment of the path, and a solo challenge has no team -- which is
 * why this was a pasted link until 20261026140000 gave challenge shots a
 * namespace of their own, keyed on the entry:
 *
 *     challenge/{game}/{entry}/{uuid}.webp
 *
 * challenge_add_shot rebuilds that same prefix server-side and refuses a path
 * that does not start with it, so a tampered path buys nothing.
 *
 * No imgbb mirror. That exists so a Discord message can embed a tile's proof;
 * a challenge posts no such message, and a copy on someone else's host is not
 * worth making for nobody to read.
 */
export async function uploadChallengeShot({ gameId, entryId, phase, file, note = null }) {
  assertWritable();
  if (!file.type.startsWith('image/')) {
    throw new Error(`${file.name || 'That file'} is not an image.`);
  }

  const blob = await downscale(file);
  if (!blob) throw new Error('Could not read that image.');

  const path = `challenge/${gameId}/${entryId}/${crypto.randomUUID()}.${extFor(blob.type)}`;
  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, blob, { contentType: blob.type, upsert: false });
  if (upErr) throw new Error(upErr.message);

  const { data, error } = await supabase.rpc('challenge_add_shot', {
    p_game_id: gameId,
    p_phase: phase,
    p_storage_path: path,
    p_note: note,
  });
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Buy-ins: one screenshot of a payment, and what was sent and how
 * (20261207180000). Same order as every upload here -- the file first, then
 * the row -- and the same folder rule: buyin/{game}/{player}/…, which is the
 * only place the bucket lets a player write a buy-in picture, and the prefix
 * buyin_send checks again before it registers one.
 */
export async function uploadBuyinShot({ gameId, profileId, file, claimed, paidVia, note = null }) {
  assertWritable();
  if (!file.type.startsWith('image/')) {
    throw new Error(`${file.name || 'That file'} is not an image.`);
  }

  const blob = await downscale(file);
  if (!blob) throw new Error('Could not read that image.');

  const path = `buyin/${gameId}/${profileId}/${crypto.randomUUID()}.${extFor(blob.type)}`;
  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, blob, { contentType: blob.type, upsert: false });
  if (upErr) throw new Error(upErr.message);

  const { data, error } = await supabase.rpc('buyin_send', {
    p_game_id: gameId,
    p_claimed: claimed,
    p_paid_via: paidVia,
    p_storage_path: path,
    p_note: note,
  });
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Snakes: hand in a pet screenshot for one rollback instead of the tile
 * (20261005130000). Same folder as the tile's proof, so the bucket's insert
 * policy and the path check work unchanged -- but snakes_trade_pet keeps it out
 * of tile_evidence, so it never counts towards the tile. Once per team per
 * tile; the server refuses a second one. Answers { rollbacks_available }.
 */
export async function tradePet({ gameId, teamId, claimId, file }) {
  const { path, publicUrl } = await storeImage({ gameId, teamId, claimId, file });
  const { data, error } = await supabase.rpc('snakes_trade_pet', {
    p_claim_id: claimId,
    p_storage_path: path,
    p_public_url: publicUrl,
  });
  if (error) throw new Error(error.message);
  return data;
}

/** Shrink, store under the claim's folder and mirror one image; answers its path. */
async function storeImage({ gameId, teamId, claimId, file }) {
  assertWritable();
  if (!file.type.startsWith('image/')) {
    throw new Error(`${file.name || 'That file'} is not an image.`);
  }

  const blob = await downscale(file);
  if (!blob) throw new Error('Could not read that image.');

  const ext = extFor(blob.type);
  const path = `${gameId}/${teamId}/${claimId}/${crypto.randomUUID()}.${ext}`;

  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, blob, { contentType: blob.type, upsert: false });
  if (upErr) throw new Error(upErr.message);

  // Best-effort: a public mirror for the Discord message to embed. Never
  // blocks the submission — see lib/imgbb.js.
  const publicUrl = await uploadToImgbb(blob);
  return { path, publicUrl };
}

/**
 * Signed URLs for display. The bucket is private, so there is no public URL to
 * build; these expire, which is the point — a link pasted into the wrong
 * Discord channel stops working rather than leaking a tile for the rest of the
 * event.
 */
export async function signedUrls(paths, expiresIn = 3600) {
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
