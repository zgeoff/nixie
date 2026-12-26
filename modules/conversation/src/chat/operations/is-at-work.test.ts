import { expect, test } from 'bun:test';
import { isAtWork } from './is-at-work.ts';

test.each([
  ['a call that runs', null, true],
  ['a call that a restart cut off', 'stopped', true],
  ['a call that ended', 'done', false],
  ['a call that waits for your approval', 'asked', false],
] as const)('it says whether %s is at work', (_case, outcome, expected) => {
  expect(isAtWork({ outcome })).toBe(expected);
});
