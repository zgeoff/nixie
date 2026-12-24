import { expect, test } from 'bun:test';
import { formatClockDuration } from './format-clock-duration.ts';

test.each([
  { durationMs: 200, text: '0:01' },
  { durationMs: 41_000, text: '0:41' },
  { durationMs: 3_725_000, text: '1:02:05' },
])('it formats $durationMs ms as $text', (row) => {
  expect(formatClockDuration(row.durationMs)).toBe(row.text);
});
