import { expect, test } from 'bun:test';
import { collectTranscriptToolNames } from './collect-transcript-tool-names';
import type { StepToolSearch } from './types';

test.each<{ row: string; search: StepToolSearch | undefined; expected: string[] }>([
  {
    row: 'with tool search off, every live tool',
    search: undefined,
    expected: ['beds.read', 'tracker.lookup'],
  },
  {
    row: 'with tool search on, each live tool the opening holds, and the search tool',
    search: {
      listed: ['mcp__nixie__beds_read', 'mcp__nixie__tool_search'],
      deferred: [],
      loaded: [],
    },
    expected: ['beds.read', 'tool.search'],
  },
  {
    row: 'with tool search on, no tool the opening holds that is no longer live',
    search: {
      listed: ['mcp__nixie__seeds_order', 'mcp__nixie__tool_search'],
      deferred: ['mcp__nixie__seeds_order'],
      loaded: [],
    },
    expected: ['tool.search'],
  },
])('it gives a call $row', (testCase) => {
  expect(
    collectTranscriptToolNames(['beds.read', 'tracker.lookup'], testCase.search),
  ).toStrictEqual(testCase.expected);
});
