import { expect, test } from 'bun:test';
import { hasMissedMinute } from './has-missed-minute.ts';

test.each([
  ['a call that was never live', { live_at_ms: null, minutes: 0 }, 900_000, false],
  ['a minute that has yet to start', { live_at_ms: 10_000, minutes: 1 }, 69_999, false],
  ['a minute that began 30 seconds ago', { live_at_ms: 10_000, minutes: 1 }, 100_000, false],
  ['a minute that began longer ago', { live_at_ms: 10_000, minutes: 1 }, 100_001, true],
])('it tells whether nixie was off from %s', (_name, call, nowMs, expected) => {
  expect(hasMissedMinute(call, nowMs)).toBe(expected);
});
