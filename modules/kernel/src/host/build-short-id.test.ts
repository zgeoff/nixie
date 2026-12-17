import { expect, test } from 'bun:test';
import { buildShortID } from './build-short-id.ts';

test.each([
  ['b', [0, 1, 2, 3, 4, 5, 6, 7], 'b01234567'],
  ['q', [10, 35, 36, 71, 255, 0, 0, 0], 'qaz0z3000'],
  ['rem', [9, 9, 9, 9, 9, 9, 9, 9], 'rem99999999'],
])('it builds prefix %s with bytes %p as %s', (prefix, bytes, shortID) => {
  expect(buildShortID(prefix, Uint8Array.from(bytes))).toBe(shortID);
});
