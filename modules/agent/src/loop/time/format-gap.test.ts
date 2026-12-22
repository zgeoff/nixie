import { expect, test } from 'bun:test';
import { formatGap } from './format-gap.ts';

test.each([
  { gapMs: -5000, text: '0 s' },
  { gapMs: 40_900, text: '40 s' },
  { gapMs: 720_000, text: '12 min' },
  { gapMs: 10_800_000, text: '3 h' },
  { gapMs: 11_520_000, text: '3 h 12 min' },
  { gapMs: 86_400_000, text: '1 day' },
  { gapMs: 187_200_000, text: '2 days 4 h' },
])('it writes $gapMs ms as $text', (row) => {
  expect(formatGap(row.gapMs)).toBe(row.text);
});
