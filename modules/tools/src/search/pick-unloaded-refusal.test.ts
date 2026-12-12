import { expect, test } from 'bun:test';
import { pickUnloadedRefusal } from './pick-unloaded-refusal';

test.each([
  { row: 'with tool search off', search: undefined, expected: null },
  {
    row: 'when no result loaded it',
    search: { deferred: ['mcp__nixie__seeds_order'], loaded: [] },
    expected:
      'mcp__nixie__seeds_order is a deferred tool that no search has loaded, so it did not run. ' +
      'Call mcp__nixie__tool_search to load it, then call it again.',
  },
  {
    row: 'when an earlier result loaded it',
    search: { deferred: ['mcp__nixie__seeds_order'], loaded: ['mcp__nixie__seeds_order'] },
    expected: null,
  },
  {
    row: 'when the opening does not defer it',
    search: { deferred: ['mcp__nixie__tide_read'], loaded: [] },
    expected: null,
  },
])('it decides a call of a deferred tool $row', (testCase) => {
  expect(pickUnloadedRefusal('mcp__nixie__seeds_order', testCase.search)).toBe(testCase.expected);
});
