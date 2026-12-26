import { expect, test } from 'bun:test';
import { formatGap } from './format-gap.ts';

test.each([
  [-5000, '0 s'],
  [40_000, '40 s'],
  [12 * 60_000 + 59_000, '12 min'],
  [3 * 3_600_000, '3 h'],
  [3 * 3_600_000 + 12 * 60_000, '3 h 12 min'],
  [86_400_000, '1 day'],
  [2 * 86_400_000 + 4 * 3_600_000 + 59 * 60_000, '2 days 4 h'],
])('it words a gap of %d ms as %s', (gapMs, expected) => {
  expect(formatGap(gapMs)).toBe(expected);
});
