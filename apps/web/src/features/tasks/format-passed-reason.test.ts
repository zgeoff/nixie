import { expect, test } from 'bun:test';
import { formatPassedReason } from './format-passed-reason.ts';

test.each([
  { passed: { missed: 0, reason: null }, text: 'came late' },
  { passed: { missed: 1, reason: null }, text: 'came late, with 1 earlier time' },
  { passed: { missed: 0, reason: 'held' }, text: 'skipped, because the task was paused' },
  {
    passed: { missed: 2, reason: 'working' },
    text: 'skipped, because its last start was still at work, with 2 earlier times',
  },
  { passed: { missed: 0, reason: 'the gate was shut' }, text: 'skipped: the gate was shut' },
])('it says why a time passed: $text', (row) => {
  expect(formatPassedReason(row.passed)).toBe(row.text);
});
