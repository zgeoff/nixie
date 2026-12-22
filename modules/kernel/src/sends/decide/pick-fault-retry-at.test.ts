import { expect, test } from 'bun:test';
import { pickFaultRetryAt } from './pick-fault-retry-at.ts';

test.each([
  { faults: 1, expected: 1_030_000 },
  { faults: 2, expected: 1_120_000 },
  { faults: 3, expected: 1_480_000 },
  { faults: 4, expected: 2_800_000 },
  { faults: 40, expected: 2_800_000 },
])('it waits longer after fault number $faults, and at most 30 minutes', (row) => {
  expect(pickFaultRetryAt(1_000_000, row.faults)).toBe(row.expected);
});
