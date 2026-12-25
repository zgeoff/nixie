import { expect, test } from 'bun:test';
import { formatLapsesIn } from './format-lapses-in.ts';

test.each([
  [59_999, 'Lapses in less than a minute'],
  [60_000, 'Lapses in 1 minute'],
  [59 * 60_000, 'Lapses in 59 minutes'],
  [60 * 60_000, 'Lapses in 1 hour'],
  [47 * 3_600_000, 'Lapses in 47 hours'],
  [3 * 86_400_000, 'Lapses in 3 days'],
])('it says how long a card with %p ms left has', (leftMs, expected) => {
  expect(formatLapsesIn(1_800_000_000_000 + leftMs, 1_800_000_000_000)).toBe(expected);
});
