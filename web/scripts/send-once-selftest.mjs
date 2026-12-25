// Handing in a screenshot over a bad connection (lib/sendOnce.js), and marking
// the ones that are the same file (lib/samePictures.js).
//
// Storage and the database are fakes here: storage remembers paths, and the
// database counts a path once, as the real one does. What is tested is that the
// page offers the same path every time, and gives up waiting.

import assert from 'node:assert/strict';
import { NoAnswer, mayHaveLanded, registerOnce, storeOnce, within } from '../src/lib/sendOnce.js';
import { samePictureText, withSamePictures } from '../src/lib/samePictures.js';

const png = (name) => new File(['x'], name, { type: 'image/png' });

function makeSite() {
  const site = { files: new Set(), counted: new Set(), shrunk: 0, mirrored: 0, dropUpload: 0, loseUploadAnswer: 0 };
  site.bucket = {
    async upload(path) {
      if (site.dropUpload > 0) { site.dropUpload -= 1; return { error: { message: 'Failed to fetch' } }; }
      if (site.files.has(path)) return { error: { message: 'The resource already exists', statusCode: '409' } };
      site.files.add(path);
      if (site.loseUploadAnswer > 0) { site.loseUploadAnswer -= 1; return { error: { message: 'Failed to fetch' } }; }
      return { error: null };
    },
  };
  site.store = (file, folder = 'g/t/c') => storeOnce(file, {
    folder,
    bucket: site.bucket,
    prepare: async () => { site.shrunk += 1; return new Blob(['x'], { type: 'image/webp' }); },
    extFor: () => 'webp',
    mirror: async () => { site.mirrored += 1; return 'https://i.ibb.co/a/b.webp'; },
  });
  site.register = async (path, answer = { data: 'ok', error: null, status: 200 }) => {
    if (answer.data) site.counted.add(path);
    return answer;
  };
  return site;
}

const lost = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 };

// ---- the answer is lost after the database counted it ----
{
  const site = makeSite();
  const file = png('a.png');
  const { path, link } = await site.store(file);
  assert.equal(link, 'https://i.ibb.co/a/b.webp');
  site.counted.add(path);
  await assert.rejects(registerOnce(file, Promise.resolve(lost)), NoAnswer);
  assert.equal(mayHaveLanded(file), true, 'nobody knows, and the screen can say so');

  const again = await site.store(file);
  assert.equal(again.path, path, 'the second try is the same picture');
  assert.equal(again.link, link);
  assert.equal(await registerOnce(file, site.register(again.path)), 'ok');
  assert.equal(site.counted.size, 1, 'counted once');
  assert.equal(site.files.size, 1, 'stored once');
  assert.deepEqual([site.shrunk, site.mirrored], [1, 1], 'and prepared once');
  assert.equal(mayHaveLanded(file), false);

  // Done with: handing the very same File in again is a new hand-in.
  assert.notEqual((await site.store(file)).path, path);
}

// ---- the upload fails, or its answer does ----
for (const way of ['dropUpload', 'loseUploadAnswer']) {
  const site = makeSite();
  site[way] = 1;
  const file = png('b.png');
  await assert.rejects(site.store(file), NoAnswer, way);
  assert.equal(mayHaveLanded(file), false, 'nothing was handed in yet');
  await site.store(file);
  assert.equal(site.files.size, 1, `${way}: one file, no "already exists"`);
}

// ---- a refusal is a refusal, not a lost connection ----
{
  const site = makeSite();
  const file = png('c.png');
  await site.store(file);
  await assert.rejects(
    registerOnce(file, Promise.resolve({ data: null, error: { message: 'Time is up' }, status: 400 })),
    (e) => !(e instanceof NoAnswer) && e.message === 'Time is up',
  );
  assert.equal(mayHaveLanded(file), false);
  // A gateway that gave up says nothing about what the database did.
  await assert.rejects(
    registerOnce(file, Promise.resolve({ data: null, error: { message: 'upstream' }, status: 504 })), NoAnswer);
  assert.equal(mayHaveLanded(file), true);
}
{
  const file = png('d.png');
  const bucket = { upload: async () => ({ error: { message: 'new row violates row-level security policy', statusCode: '403' } }) };
  await assert.rejects(
    storeOnce(file, { folder: 'x', bucket, prepare: async () => new Blob(['x']), extFor: () => 'webp' }),
    (e) => !(e instanceof NoAnswer) && /row-level/.test(e.message));
}

// ---- two pictures, and one picture on two tiles, are different hand-ins ----
{
  const site = makeSite();
  const file = png('e.png');
  const a = await site.store(file);
  assert.notEqual((await site.store(png('e.png'))).path, a.path, 'picked again from disk');
  assert.notEqual((await site.store(file, 'g/t/other')).path, a.path);
}

// ---- waiting ends ----
{
  await assert.rejects(within(20, new Promise(() => {})), NoAnswer);
  assert.equal(await within(1000, Promise.resolve(5)), 5);
  assert.equal(await within(1000, undefined), undefined, 'a screen with nothing to open first');
  await assert.rejects(within(1000, Promise.reject(new Error('Not your tile'))), /Not your tile/);
  await assert.rejects(within(1000, Promise.reject(new TypeError('Load failed'))), NoAnswer, 'Safari');
}

// ---- the same file handed in twice ----
{
  const rows = [
    { id: '1', tile_name: 'Whip', uploaded_by_name: 'Ann', at: 'A1' },
    { id: '2', tile_name: 'Coif', uploaded_by_name: 'Ben', at: 'B2' },
    { id: '3', tile_name: 'Pet', uploaded_by_name: 'Cat', at: 'C3' },
    { id: 'pet-4', tile_name: 'Pet', uploaded_by_name: 'Cat', at: 'C3' },
  ];
  assert.equal(withSamePictures(rows, null), rows, 'a database without it marks nothing');
  const out = withSamePictures(rows, [
    { row_id: '1', picture: 'x' }, { row_id: '2', picture: 'x' }, { row_id: '9', picture: 'y' }, { row_id: '3', picture: 'y' }]);
  assert.deepEqual(out.map((r) => r.same?.map((o) => o.id)), [['2'], ['1'], undefined, undefined]);
  const t = samePictureText(out[0], (r) => r.at);
  assert.equal(t.label, 'Same picture as B2');
  assert.match(t.title, /Coif \(B2\), Ben/);
  assert.equal(samePictureText(out[2], (r) => r.at), null);
  const three = withSamePictures(rows, ['1', '2', 'pet-4'].map((row_id) => ({ row_id, picture: 'z' })));
  assert.equal(samePictureText(three[3], (r) => r.at).label, 'Same picture as 2 others');
}

console.log('send-once: all checks passed');
