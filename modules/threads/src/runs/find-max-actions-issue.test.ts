import { expect, test } from 'bun:test';
import { findMaxActionsIssue } from './find-max-actions-issue.ts';

test.each([
  [{}, null],
  [{ 'yard.dig': 1 }, null],
  [{ 'yard.mow': 1 }, 'maxActions names yard.mow, which the run does not have'],
  [{ 'yard.dig': 0 }, 'maxActions gives yard.dig 0; give a whole number of 1 or more'],
  [
    { 'yard.dig': 2 ** 53 },
    'maxActions gives yard.dig 9007199254740992; give a whole number of 1 or more',
  ],
  [{ 'yard.dig': 1.5 }, 'maxActions gives yard.dig 1.5; give a whole number of 1 or more'],
])('it reads the limits %j as %j', (maxActions, issue) => {
  expect(findMaxActionsIssue(maxActions, (operation) => operation === 'yard.dig')).toBe(issue);
});
