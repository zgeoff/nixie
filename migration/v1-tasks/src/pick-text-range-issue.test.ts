import { expect, test } from 'bun:test';
import { pickTextRangeIssue } from './pick-text-range-issue';

test.each([
  ['a name of 120 characters', 'n'.repeat(120), 'Sum up the mail.'],
  ['a brief of 20,000 characters', 'Digest', 'b'.repeat(20_000)],
  ['a name whose spaces trim it to 120 characters', ` ${'n'.repeat(120)} `, 'Sum up the mail.'],
])('it finds no issue with %s', (_case, name, brief) => {
  expect(pickTextRangeIssue({ name, brief })).toBeNull();
});

test.each([
  [
    'a name of 121 characters',
    'n'.repeat(121),
    'Sum up the mail.',
    'its name is 121 characters, over the 120 a v2 task takes',
  ],
  [
    'a brief of 20,001 characters',
    'Digest',
    'b'.repeat(20_001),
    'its brief is 20001 characters, over the 20000 a v2 task takes',
  ],
  [
    'a name of only spaces',
    '   ',
    'Sum up the mail.',
    'its name is empty, and a v2 task needs one',
  ],
  ['an empty brief', 'Digest', '', 'its brief is empty, and a v2 task needs one'],
])('it reports %s', (_case, name, brief, issue) => {
  expect(pickTextRangeIssue({ name, brief })).toBe(issue);
});
