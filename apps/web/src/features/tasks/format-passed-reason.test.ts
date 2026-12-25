import { expect, test } from 'bun:test';
import { formatPassedReason } from './format-passed-reason.ts';

test.each([
  { reason: 'held', missed: 0, text: 'skipped, because the task was paused or at a limit' },
  {
    reason: 'working',
    missed: 2,
    text: 'skipped, because its last start was still at work, with 2 earlier times',
  },
  { reason: 'too-late', missed: 0, text: 'skipped, because it was too late to start' },
  {
    reason: 'catch-up-off',
    missed: 1,
    text: 'skipped, because its schedule makes up no missed time, with 1 earlier time',
  },
  { reason: 'outside-hours', missed: 0, text: 'skipped, because its hours were over' },
  { reason: 'the gate was shut', missed: 0, text: 'skipped: the gate was shut' },
])('it says why a time went by: $text', (row) => {
  const passed = { dueAtMs: 0, cameAtMs: null, missed: row.missed, reason: row.reason };

  expect(formatPassedReason(passed)).toBe(row.text);
});

test('it says how late a time came', () => {
  const late = { dueAtMs: 0, cameAtMs: 45 * 60_000, missed: 0, reason: null };

  expect(formatPassedReason(late)).toBe('came 45 minutes late');
});
