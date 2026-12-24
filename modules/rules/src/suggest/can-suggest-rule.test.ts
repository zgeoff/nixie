import { expect, test } from 'bun:test';
import { canSuggestRule } from './can-suggest-rule.ts';

test.each([
  ['once the approvals are in, with no rejection, open suggestion or quiet time', {}, true],
  ['with an approval too few', { approvedCount: 2 }, false],
  ['with one rejection in the window', { rejectedCount: 1 }, false],
  ['while one is open', { hasOpenSuggestion: true }, false],
  ['while the rules in force decide the actions', { isDecided: true }, false],
  ['during the quiet time', { quietUntilMs: 1001 }, false],
  ['at the end of the quiet time', { quietUntilMs: 1000 }, false],
  ['once the quiet time is past', { quietUntilMs: 999 }, true],
])('it answers %s', (_title, changed, expected) => {
  const facts = {
    nowMs: 1000,
    approvals: 3,
    approvedCount: 3,
    rejectedCount: 0,
    hasOpenSuggestion: false,
    quietUntilMs: null,
    isDecided: false,
    ...changed,
  };

  expect(canSuggestRule(facts)).toBe(expected);
});
