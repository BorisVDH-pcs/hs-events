// A public mirror of one evidence/pet-jar screenshot, purely so a Discord
// webhook message can embed it inline. imgbb rather than a signed Supabase
// URL because the relay is pure Postgres (pg_net) with no way to mint a
// signed URL synchronously — imgbb takes the bytes the browser already has.
//
// Best-effort by design, matching the relay's own "a shot must not fail
// because a chat service is having a bad day": if the key is unset or the
// upload fails, evidence/pet-jar submission proceeds exactly as it did before
// this existed, just without an image riding along in Discord.

// Anyone with its address can open this copy, and clearing an event's files
// does not reach it. So imgbb deletes it by itself after 30 days; the evidence
// in our own storage stays. An old Discord message may lose its picture then.
export const KEEP_SECONDS = 30 * 24 * 60 * 60;

const KEY = import.meta.env?.VITE_IMGBB_API_KEY;

// Longer than imgbb ever needs, and short enough that its bad day costs the
// player a pause rather than the submission.
const LIMIT_MS = 12_000;

/** Upload a blob to imgbb; returns its public URL, or null if unavailable. */
export async function uploadToImgbb(blob, key = KEY) {
  if (!key || !blob) return null;

  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), LIMIT_MS);
  try {
    const form = new FormData();
    form.append('image', blob);

    const query = new URLSearchParams({ expiration: KEEP_SECONDS, key });
    const res = await fetch(`https://api.imgbb.com/1/upload?${query}`, {
      method: 'POST',
      body: form,
      signal: giveUp.signal,
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.data?.url) {
      console.warn('imgbb upload failed', body?.error?.message ?? res.status);
      return null;
    }
    return body.data.url;
  } catch (err) {
    console.warn('imgbb upload failed', err.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
