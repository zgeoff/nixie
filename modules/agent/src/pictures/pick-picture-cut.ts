// How many pictures, and how many bytes of them, one request to a model carries.
export interface PictureLimit {
  readonly count: number;
  readonly bytes: number;
}

// One message or result of a transcript, with the size of each picture it shows.
export interface PictureEntry {
  readonly bytes: readonly number[];
}

// The first entry whose pictures still go to the model; those before it go as markers. Past the limit
// the newest are kept down to half of it, so the next picture doesn't move the cut again and a
// provider's cache holds. An entry whose own pictures pass the limit sends none.
export function pickPictureCut(
  entries: readonly PictureEntry[],
  earlier: number,
  limit: PictureLimit,
): number {
  const isPast = (from: number, most: PictureLimit): boolean => {
    const sizes = entries.slice(from).flatMap((entry) => entry.bytes);

    return sizes.length > most.count || sizes.reduce((sum, size) => sum + size, 0) > most.bytes;
  };

  if (!isPast(earlier, limit)) {
    return earlier;
  }

  const newest = entries.findLastIndex((entry) => entry.bytes.length > 0);

  const oversized = entries.findLastIndex(
    (entry) =>
      entry.bytes.length > limit.count ||
      entry.bytes.reduce((sum, size) => sum + size, 0) > limit.bytes,
  );

  if (oversized === newest) {
    return newest + 1;
  }

  const half = { count: limit.count / 2, bytes: limit.bytes / 2 };
  let from = newest;

  while (from - 1 > oversized && from > earlier && !isPast(from - 1, half)) {
    from -= 1;
  }

  return from;
}
