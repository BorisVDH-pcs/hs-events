/**
 * Marks the screenshots on the organiser's review screen that are one and the
 * same file, handed in more than once (admin_same_pictures).
 *
 * A mark and not a refusal: one picture can honestly show two drops, and only
 * the organiser can see whether it does. It finds the same file sent again. It
 * does not find the same moment captured twice, or a picture cut or saved
 * again, so nothing on screen may say that unmarked ones are all different.
 */

/**
 * The rows, each matching one with `same`: the other rows that have its picture.
 *
 * @param {{id: string}[]} rows
 * @param {{row_id: string, picture: string}[]|null} same null when the database
 *   has no such function yet
 */
export function withSamePictures(rows, same) {
  if (!same?.length) return rows;
  const pictureOf = new Map(same.map((s) => [s.row_id, s.picture]));
  const sharing = new Map();
  for (const r of rows) {
    const picture = pictureOf.get(r.id);
    if (!picture) continue;
    if (!sharing.has(picture)) sharing.set(picture, []);
    sharing.get(picture).push(r);
  }
  return rows.map((r) => {
    const others = (sharing.get(pictureOf.get(r.id)) ?? []).filter((o) => o.id !== r.id);
    return others.length ? { ...r, same: others } : r;
  });
}

/**
 * What the mark says: the one other place, or how many.
 * `where` names a row's square ("B2", "Tile 12").
 */
export function samePictureText(row, where) {
  if (!row.same?.length) return null;
  const list = row.same.map((o) => `${o.tile_name ?? 'a tile'} (${where(o)}), ${o.uploaded_by_name}`);
  return {
    label: row.same.length === 1 ? `Same picture as ${where(row.same[0])}` : `Same picture as ${row.same.length} others`,
    title: `This exact file was also handed in for ${list.join('; ')}. One picture can show two drops, so look before you revoke.`,
  };
}
