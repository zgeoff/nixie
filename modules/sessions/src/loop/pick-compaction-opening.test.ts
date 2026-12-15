import { expect, test } from 'bun:test';
import {
  buildMockInputAddedRecord,
  buildMockTranscriptOpenedRecord,
} from '@heynixie/models/test-utils';
import type { ToolDeclaration } from '@heynixie/wire/loop';
import { pickCompactionOpening } from './pick-compaction-opening';

test.each<{ row: string; loads: string[]; expected: ToolDeclaration[] }>([
  {
    row: 'a loaded tool loses its flag',
    loads: ['mcp__nixie__seeds_order'],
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
    loads: [],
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
])("it picks a compaction opening's tools from the superseded opening: $row", (testCase) => {
  const transcript = [
    buildMockTranscriptOpenedRecord({
      sequence: 1,
      system: 'Help plan the orchard.',
      tools: [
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
    }),
    buildMockInputAddedRecord({
      sequence: 5,
      payload: { source: 'tool', callKey: '4:0', result: 3 },
      messages: [
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: JSON.stringify({ tools: testCase.loads }) }],
          loads: testCase.loads,
        },
      ],
    }),
  ];

  expect(pickCompactionOpening(transcript)).toStrictEqual({
    system: 'Help plan the orchard.',
    tools: testCase.expected,
  });
});
