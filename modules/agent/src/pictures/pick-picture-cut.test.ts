import { expect, test } from 'bun:test';
import { pickPictureCut } from './pick-picture-cut.ts';

test.each([
  ['sends every picture while they fit', [[10], [10], [], [10]], 0, 0],
  ['keeps an earlier cut while the rest fit', [[60], [60], [10]], 1, 1],
  ['keeps the newest down to half the count', [[1], [1], [1], [1], [1]], 0, 3],
  ['keeps the newest down to half the bytes', [[40], [40], [20], [20]], 0, 2],
  ['keeps the newest even when it is over half', [[30], [30], [80]], 0, 2],
  ['sends none of a newest message that passes the limit alone', [[10], [1, 1, 1, 1, 1]], 0, 2],
  ['sends only what follows an older message over the limit', [[200], [10], [10]], 0, 1],
])('#pickPictureCut %s', (_name, sizes, earlier, from) => {
  const entries = sizes.map((bytes) => ({ bytes }));

  expect(pickPictureCut(entries, earlier, { count: 4, bytes: 100 })).toBe(from);
});
