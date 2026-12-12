import { expect, test } from 'bun:test';
import { pickSearchCall } from './pick-search-call';

test.each([
  {
    title: 'a search for a deferred tool that no result loaded',
    tools: [{ name: 'mcp__nixie__seed_order', defer_loading: true }],
    messages: [],
    expected: { name: 'mcp__nixie__tool_search', input: { query: 'seed order' } },
  },
  {
    title: 'no search for a deferred tool that a search result loaded',
    tools: [{ name: 'mcp__nixie__seed_order', defer_loading: true }],
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_1',
            content: [{ type: 'tool_reference', tool_name: 'mcp__nixie__seed_order' }],
          },
        ],
      },
    ],
    expected: null,
  },
  {
    title: 'no search for a tool the request sends in full',
    tools: [{ name: 'mcp__nixie__seed_order' }],
    messages: [],
    expected: null,
  },
  {
    title: 'no search for a tool the request leaves out',
    tools: [],
    messages: [],
    expected: null,
  },
])('it picks $title', (row) => {
  expect(pickSearchCall('mcp__nixie__seed_order', row)).toStrictEqual(row.expected);
});
