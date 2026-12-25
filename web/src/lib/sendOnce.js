// Handing in a screenshot over a connection that comes and goes.
//
// ONE NAME PER PICTURE. A page whose answer is lost cannot know whether the
// database counted the screenshot, so the only safe thing to do is to send it
// again, and the only way that is safe is if the database can tell it is the
// same one. So a picture gets its file name once, on the first try, and keeps
// it for every try after that. The database answers a name it already has with
// what became of it, and counts nothing
// (supabase/migrations/20261225130100_send_once.sql).
//
// The name hangs off the File object itself. Picking the same file from disk a
// second time makes a new File, and so a new name: that is somebody handing it
// in twice on purpose, and it is the organiser's to judge, not ours to swallow.
//
// AN END TO WAITING. A request on a dead connection can wait forever, and the
// button said "Submitting…" for as long. Every step now has a limit, after
// which the screen says so and keeps the picture for another try.

/** A picture is 100 to 500 KB; this is a minute on a very poor connection. */
export const UPLOAD_MS = 60_000;
export const ANSWER_MS = 20_000;

/** The site did not answer, so nobody can say whether it worked. Try again. */
export class NoAnswer extends Error {
  constructor() {
    super('No answer from the site. Your screenshot is still here: check your connection '
      + 'and try again. It will not count twice.');
    this.name = 'NoAnswer';
  }
}

/** `promise`, or NoAnswer once `ms` have gone by without one. */
export function within(ms, promise) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswer()), ms);
  });
  return Promise.race([Promise.resolve(promise), limit])
    // How Chrome, Firefox and Safari say the request never got through.
    .catch((e) => {
      throw /failed to fetch|networkerror|load failed/i.test(e?.message ?? '') ? new NoAnswer() : e;
    })
    .finally(() => clearTimeout(timer));
}

/**
 * Whether an error means "never heard back" rather than "refused". supabase-js
 * reports a request that failed on the way with status 0 or none; a gateway's
 * 5xx is no word from the database either.
 */
function unheard(error, status) {
  const code = Number(status ?? error?.status ?? error?.statusCode ?? 0);
  return !code || code >= 500;
}

// ---- what is known about each picture ----

const receipts = new WeakMap();

function receiptFor(file) {
  let r = receipts.get(file);
  if (!r) {
    r = { id: crypto.randomUUID(), blob: null, path: null, link: undefined, unsure: false };
    receipts.set(file, r);
  }
  return r;
}

/**
 * Whether this picture may already be counted: it was handed in, and no answer
 * came. What was said about it then (which drop, how much) is what counts, so
 * a screen keeps those as they are until the next try settles it.
 */
export const mayHaveLanded = (file) => Boolean(receipts.get(file)?.unsure);

/**
 * Puts a picture in storage, once, however often it is asked.
 *
 * @param {File}     file
 * @param {string}   folder   where it goes, no trailing slash
 * @param {object}   bucket   supabase.storage.from(…)
 * @param {function} prepare  file -> the blob to send (lib/evidence.js downscale)
 * @param {function} extFor   blob type -> file extension
 * @param {function} [mirror] blob -> a public link or null; best effort
 * @returns {Promise<{path: string, link: string|null}>}
 */
export async function storeOnce(file, { folder, bucket, prepare, extFor, mirror }) {
  const r = receiptFor(file);
  if (!r.blob) r.blob = await prepare(file);
  if (!r.blob) throw new Error('Could not read that image.');

  // Another folder means another tile or event: a different hand-in.
  const path = `${folder}/${r.id}.${extFor(r.blob.type)}`;
  if (r.path !== path) {
    const { error } = await within(UPLOAD_MS,
      bucket.upload(path, r.blob, { contentType: r.blob.type, upsert: false }));
    // "Already exists" is an earlier try that did arrive.
    const there = error && (String(error.statusCode) === '409' || /already exists/i.test(error.message));
    if (error && !there) throw unheard(error) ? new NoAnswer() : new Error(error.message);
    r.path = path;
    r.unsure = false;
  }
  if (mirror && r.link === undefined) r.link = await mirror(r.blob);
  return { path, link: r.link ?? null };
}

/**
 * Registers a stored picture: `call` is the supabase.rpc() that does it. The
 * picture is forgotten once the database has said yes.
 */
export async function registerOnce(file, call) {
  const r = receiptFor(file);
  r.unsure = true;
  const { data, error, status } = await within(ANSWER_MS, call);
  if (error) {
    if (unheard(error, status)) throw new NoAnswer();
    r.unsure = false;
    throw new Error(error.message);
  }
  receipts.delete(file);
  return data;
}
