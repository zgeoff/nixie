import { expect, test } from 'bun:test';
import { formatLength } from './format-length.ts';

test.each([
  [7 * 24 * 60 * 60_000, '7 days'],
  [60 * 60_000, '1 hour'],
  [90 * 60_000, '90 minutes'],
  [90_000, '90 seconds'],
])('it writes %i ms as %s', (lengthMs, words) => {
  expect(formatLength(lengthMs)).toBe(words);
});
