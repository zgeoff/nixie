import { expect, test } from 'bun:test';
import { pickNextTryAt } from './pick-next-try-at.ts';

test.each([
  { failures: 0, atMs: 1000 + 30_000 },
  { failures: 1, atMs: 1000 + 30_000 },
  { failures: 2, atMs: 1000 + 120_000 },
  { failures: 3, atMs: 1000 + 480_000 },
  { failures: 4, atMs: 1000 + 1_800_000 },
  { failures: 9, atMs: 1000 + 1_800_000 },
])('it waits until $atMs after $failures failures', (row) => {
  expect(pickNextTryAt(1000, row.failures)).toBe(row.atMs);
});
