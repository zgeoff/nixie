import { expect, test } from 'bun:test';
import { findRangeRefusal } from './find-range-refusal.ts';

test.each([
  ['the whole file', null, null],
  ['a start alone', 94, null],
  ['an end at the very end of the file', null, 95],
  ['a part in the middle', 70, 90],
])('it takes %s', (_title, fromSeconds, toSeconds) => {
  expect(findRangeRefusal({ fromSeconds, toSeconds }, 94_200)).toBeNull();
});

test.each([
  ['starts at the end', 95, null],
  ['ends past the end', null, 96],
  ['starts and ends past the end', 200, 100],
])('it gives the length of the file for a part that %s', (_title, fromSeconds, toSeconds) => {
  expect(findRangeRefusal({ fromSeconds, toSeconds }, 95_000)).toStrictEqual({
    kind: 'outside-file',
    durationMs: 95_000,
  });
});

test.each([
  ['before its start', 70, 30],
  ['at its start', 70, 70],
  ['at the start of the file', null, 0],
])('it refuses a part that ends %s', (_title, fromSeconds, toSeconds) => {
  expect(findRangeRefusal({ fromSeconds, toSeconds }, 95_000)).toStrictEqual({
    kind: 'to-before-from',
  });
});
