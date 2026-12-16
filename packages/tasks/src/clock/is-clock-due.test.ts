import { expect, test } from 'bun:test';
import { isClockDue } from './is-clock-due.ts';

test.each([
  { title: 'a thread idle for the whole wait', idleSinceMs: 1000, nowMs: 901_000, due: true },
  { title: 'a thread idle past the wait', idleSinceMs: 1000, nowMs: 5_000_000, due: true },
  { title: 'a thread idle for less than the wait', idleSinceMs: 1000, nowMs: 900_999, due: false },
])('it says whether the clock is due for $title', (row) => {
  expect(isClockDue(row.idleSinceMs, row.nowMs, 900_000)).toBe(row.due);
});
