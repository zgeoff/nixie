import { expect, test } from 'bun:test';
import { isLaterAllowed } from './is-later-allowed.ts';

test.each([
  ['in the past', -60_000, null, false],
  ['30 seconds ahead', 30_000, null, false],
  ['1 minute ahead', 60_000, null, true],
  ['30 days ahead', 30 * 86_400_000, null, true],
  ['31 days ahead', 31 * 86_400_000, null, false],
  ['before the deadline', 3_600_000, 7_200_000, true],
  ['at the deadline', 7_200_000, 7_200_000, false],
])('it takes a time %s as %p', (_name, aheadMs, deadlineAheadMs, expected) => {
  const nowMs = 1_900_000_000_000;
  const deadlineMs = deadlineAheadMs === null ? null : nowMs + deadlineAheadMs;

  expect(isLaterAllowed(nowMs, nowMs + aheadMs, deadlineMs)).toBe(expected);
});
