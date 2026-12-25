import { expect, test } from 'bun:test';
import { findSetIssue } from './find-set-issue.ts';

test.each([
  {
    name: 'a due time that no clock gives',
    at: 0,
    expected: 'reminders.set has no usable when.at',
  },
  { name: 'a due time in the future', at: 1_800_000_000_000, expected: null },
])('it gives $expected for $name', (row) => {
  const issue = findSetIssue({ name: 'Ferns', note: 'Water the ferns', when: { at: row.at } });

  expect(issue).toBe(row.expected);
});
