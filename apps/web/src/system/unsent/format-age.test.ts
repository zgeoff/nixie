import { expect, test } from 'bun:test';
import { formatAge } from './format-age.ts';

test.each([
  { writtenAtMs: null, expected: 'written earlier' },
  { writtenAtMs: 1_000_000_000, expected: 'written 0 min ago' },
  { writtenAtMs: 1_000_000_000 - 59 * 60_000, expected: 'written 59 min ago' },
  { writtenAtMs: 1_000_000_000 - 23 * 3_600_000, expected: 'written 23 h ago' },
  { writtenAtMs: 1_000_000_000 - 49 * 3_600_000, expected: 'written 2 d ago' },

  // a device whose clock was set back
  { writtenAtMs: 1_000_060_000, expected: 'written 0 min ago' },
])('it says $expected', (row) => {
  expect(formatAge(row.writtenAtMs, 1_000_000_000)).toBe(row.expected);
});
