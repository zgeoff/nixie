import { expect, test } from 'bun:test';
import { pickSuggestionEnd } from './pick-suggestion-end.ts';

test.each([
  ['asked', null],
  ['done', 'approved'],
  ['rejected', 'rejected'],
  ['expired', 'expired'],
  ['withdrawn', 'withdrawn'],
  ['denied', 'withdrawn'],
] as const)('it reads a card that is %s as %s', (state, expected) => {
  expect(pickSuggestionEnd(state)).toBe(expected);
});
