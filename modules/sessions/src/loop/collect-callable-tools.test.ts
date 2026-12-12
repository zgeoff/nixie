import { expect, test } from 'bun:test';
import {
  buildMockInputAddedRecord,
  buildMockTranscriptOpenedRecord,
} from '@heynixie/models/test-utils';
import { collectCallableTools } from './collect-callable-tools';

test('it reads the tools the opening loads and those a search loaded since', () => {
  const transcript = [
    buildMockTranscriptOpenedRecord({
      sequence: 1,
      tools: [
        { name: 'mcp__nixie__beds_read', description: 'Reads one bed.', inputSchema: {} },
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
          content: [{ type: 'text', text: '{"tools":["mcp__nixie__seeds_order"]}' }],
          loads: ['mcp__nixie__seeds_order'],
        },
      ],
    }),
  ];

  expect(collectCallableTools(transcript)).toStrictEqual([
    'mcp__nixie__beds_read',
    'mcp__nixie__seeds_order',
    'mcp__nixie__tool_search',
  ]);
});
