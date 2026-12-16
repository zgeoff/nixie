import { expect, test } from 'bun:test';
import { isInThePast } from './is-in-the-past.ts';

test.each([
  ['behind', 99_999, true],
  ['equal to', 100_000, true],
  ['a millisecond ahead of', 100_001, false],
])('it treats a due time %s the clock as in the past: %s', (_name, dueAtMs, expected) => {
  expect(isInThePast(dueAtMs, 100_000)).toBe(expected);
});
