import { expect, test } from 'bun:test';
import { findSetIssue } from './find-set-issue.ts';

test.each([
  {
    name: 'a due time that no clock gives',
    dueAtMs: 0,
    expected: 'reminders.set has no usable dueAtMs',
  },
  { name: 'a due time in the future', dueAtMs: 1_800_000_000_000, expected: null },
])('it gives $expected for $name', (row) => {
  const issue = findSetIssue({
    reminderID: 'r-1',
    occurrenceID: 'o-1',
    ownerID: 'owner',
    text: 'Water the ferns',
    dueAtMs: row.dueAtMs,
  });

  expect(issue).toBe(row.expected);
});
