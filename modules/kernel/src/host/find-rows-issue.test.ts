import { expect, test } from 'bun:test';
import { findRowsIssue } from './find-rows-issue.ts';

test.each([
  ['the same operations in another order', ['b.run', 'a.run'], null],
  ['an operation with no row', ['a.run'], 'the capabilities table has no row for b.run'],
  [
    'a row that nothing installs',
    ['a.run', 'b.run', 'c.run'],
    'it has a row for c.run, which nothing installs',
  ],
  [
    'both at once',
    ['a.run', 'c.run'],
    'the capabilities table has no row for b.run; it has a row for c.run, which nothing installs',
  ],
])('it answers %s', (_name, rows, issue) => {
  expect(findRowsIssue(rows, ['a.run', 'b.run'])).toBe(issue);
});
