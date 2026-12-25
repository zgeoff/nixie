import { expect, test } from 'bun:test';
import { parsePlaceHash } from './parse-place-hash.ts';

test.each([
  ['at-200', 200],
  ['at-soon', null],
  ['at-', null],
  ['200', null],
  ['', null],
])('it reads the time that %p names', (hash, atMs) => {
  expect(parsePlaceHash(hash)).toBe(atMs);
});
