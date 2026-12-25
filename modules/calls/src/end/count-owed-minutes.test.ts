import { expect, test } from 'bun:test';
import { countOwedMinutes } from './count-owed-minutes.ts';

test.each([
  ['a call that was never live', { live_at_ms: null, minutes: 0 }, 90_000, 0],
  ['a minute charged as it started', { live_at_ms: 10_000, minutes: 1 }, 69_999, 0],
  ['the next minute, as it starts', { live_at_ms: 10_000, minutes: 1 }, 70_000, 1],
  ['the minutes of a long drop', { live_at_ms: 10_000, minutes: 1 }, 200_000, 3],
  ['a clock that was set back', { live_at_ms: 10_000, minutes: 1 }, 0, 0],
])('it counts what is owed for %s', (_name, call, nowMs, owed) => {
  expect(countOwedMinutes(call, nowMs)).toBe(owed);
});
