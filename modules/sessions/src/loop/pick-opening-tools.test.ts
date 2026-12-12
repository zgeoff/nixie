import { expect, test } from 'bun:test';
import type { ToolDeclaration } from '@heynixie/wire/loop';
import { pickOpeningTools } from './pick-opening-tools';

test.each<{ row: string; callable: string[]; expected: ToolDeclaration[] }>([
  {
    row: 'a loaded tool loses its flag',
    callable: ['mcp__nixie__seeds_order'],
    expected: [
      { name: 'mcp__nixie__seeds_order', description: 'Orders seeds.', inputSchema: {} },
      {
        name: 'mcp__nixie__tide_read',
        description: 'Reads the tide.',
        inputSchema: {},
        isDeferred: true,
      },
      { name: 'mcp__nixie__tool_search', description: 'Finds tools.', inputSchema: {} },
    ],
  },
  {
    row: 'nothing loaded keeps every flag',
    callable: [],
    expected: [
      {
        name: 'mcp__nixie__seeds_order',
        description: 'Orders seeds.',
        inputSchema: {},
        isDeferred: true,
      },
      {
        name: 'mcp__nixie__tide_read',
        description: 'Reads the tide.',
        inputSchema: {},
        isDeferred: true,
      },
      { name: 'mcp__nixie__tool_search', description: 'Finds tools.', inputSchema: {} },
    ],
  },
])("it picks a compaction opening's tools: $row", (testCase) => {
  const tools = [
    {
      name: 'mcp__nixie__seeds_order',
      description: 'Orders seeds.',
      inputSchema: {},
      isDeferred: true as const,
    },
    {
      name: 'mcp__nixie__tide_read',
      description: 'Reads the tide.',
      inputSchema: {},
      isDeferred: true as const,
    },
    { name: 'mcp__nixie__tool_search', description: 'Finds tools.', inputSchema: {} },
  ];

  expect(pickOpeningTools(tools, testCase.callable)).toStrictEqual(testCase.expected);
});
