import { expect, test } from 'bun:test';
import { collectOldCopies } from './collect-old-copies.ts';

test.each([
  {
    title: 'the copies older than the days',
    copies: [
      { copyID: 'old', atMs: 0, bytes: 1 },
      { copyID: 'new', atMs: 432_000_000, bytes: 1 },
    ],
    removed: ['old'],
  },
  {
    title: 'the oldest copies past the size',
    copies: [
      { copyID: 'first', atMs: 518_400_000, bytes: 60 },
      { copyID: 'second', atMs: 604_800_000, bytes: 60 },
    ],
    removed: ['first'],
  },
  {
    title: 'nothing inside both limits',
    copies: [{ copyID: 'a', atMs: 604_800_000, bytes: 100 }],
    removed: [],
  },
])('it returns $title', (row) => {
  expect(collectOldCopies(row.copies, { days: 7, bytes: 100 }, 691_200_000)).toStrictEqual(
    row.removed,
  );
});
