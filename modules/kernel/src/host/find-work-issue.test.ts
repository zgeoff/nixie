import { expect, test } from 'bun:test';
import { findWorkIssue } from './find-work-issue.ts';

test.each([
  ['accepts a work that no operation is named after', 'calls.step', null],
  [
    'refuses a work that an operation is named after',
    'calls.dial',
    'calls.dial names work that goes outside and an operation; rename one of them',
  ],
  [
    'refuses a work that an operation has as an effect',
    'calls.ring',
    'calls.ring names work that goes outside and an operation; rename one of them',
  ],
])('it %s', (_name, work, issue) => {
  const found = findWorkIssue(new Set([work]), [{ name: 'calls.dial', effects: ['calls.ring'] }]);

  expect(found).toBe(issue);
});
