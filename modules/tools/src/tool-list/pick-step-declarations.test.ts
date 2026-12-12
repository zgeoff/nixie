import { expect, test } from 'bun:test';
import type { ToolDeclaration } from '@heynixie/wire/loop';
import { pickStepDeclarations } from './pick-step-declarations';

test.each<{ row: string; search: ToolDeclaration | null; expected: ToolDeclaration[] }>([
  {
    row: 'tool search off',
    search: null,
    expected: [
      { name: 'mcp__nixie__beds_read', description: 'Reads one bed.', inputSchema: {} },
      { name: 'mcp__nixie__seeds_order', description: 'Orders seeds.', inputSchema: {} },
    ],
  },
  {
    row: 'tool search on',
    search: { name: 'tool.search', description: 'Finds tools.', inputSchema: {} },
    expected: [
      { name: 'mcp__nixie__beds_read', description: 'Reads one bed.', inputSchema: {} },
      {
        name: 'mcp__nixie__seeds_order',
        description: 'Orders seeds.',
        inputSchema: {},
        isDeferred: true,
      },
      { name: 'mcp__nixie__tool_search', description: 'Finds tools.', inputSchema: {} },
    ],
  },
])('it names each tool as the model reads it, with $row', (testCase) => {
  const listed = [
    {
      declaration: { name: 'beds.read', description: 'Reads one bed.', inputSchema: {} },
      isDeferred: false,
    },
    {
      declaration: { name: 'seeds.order', description: 'Orders seeds.', inputSchema: {} },
      isDeferred: true,
    },
  ];

  expect(pickStepDeclarations(listed, testCase.search)).toStrictEqual(testCase.expected);
});

test('it puts the search tool last, unflagged, when every listed tool is deferred', () => {
  const listed = [
    {
      declaration: { name: 'seeds.order', description: 'Orders seeds.', inputSchema: {} },
      isDeferred: true,
    },
    {
      declaration: { name: 'tide.read', description: 'Reads the tide.', inputSchema: {} },
      isDeferred: true,
    },
  ];

  const search = { name: 'tool.search', description: 'Finds tools.', inputSchema: {} };

  expect(pickStepDeclarations(listed, search).at(-1)).toStrictEqual({
    name: 'mcp__nixie__tool_search',
    description: 'Finds tools.',
    inputSchema: {},
  });
});
