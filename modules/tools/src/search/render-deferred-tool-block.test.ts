import { expect, test } from 'bun:test';
import { renderDeferredToolBlock } from './render-deferred-tool-block';

test.each([
  { row: 'no deferred tool', names: [], expected: null },
  {
    row: '2 deferred tools',
    names: ['mcp__nixie__seeds_order', 'mcp__nixie__tide_read'],
    expected:
      'Deferred tools. You cannot call one of these until mcp__nixie__tool_search loads it:\n' +
      '- mcp__nixie__seeds_order\n' +
      '- mcp__nixie__tide_read',
  },
])('it renders the block for $row', (testCase) => {
  expect(renderDeferredToolBlock(testCase.names)).toBe(testCase.expected);
});
