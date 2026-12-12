import { expect, test } from 'bun:test';
import {
  buildMockInputAddedRecord,
  buildMockTranscriptOpenedRecord,
} from '@heynixie/models/test-utils';
import { collectToolLoads } from './collect-tool-loads';

test.each([
  { row: 'before the search', beforeSequence: 4, loaded: [] },
  { row: "after the search's result", beforeSequence: 6, loaded: ['mcp__nixie__seeds_order'] },
])('it reads which deferred tools are loaded $row', (testCase) => {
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

  expect(collectToolLoads(transcript, testCase.beforeSequence)).toStrictEqual({
    listed: [
      'mcp__nixie__beds_read',
      'mcp__nixie__seeds_order',
      'mcp__nixie__tide_read',
      'mcp__nixie__tool_search',
    ],
    deferred: ['mcp__nixie__seeds_order', 'mcp__nixie__tide_read'],
    loaded: testCase.loaded,
  });
});

test('it reads no tool search from an opening that offers no search tool', () => {
  const transcript = [
    buildMockTranscriptOpenedRecord({
      sequence: 1,
      tools: [{ name: 'mcp__nixie__beds_read', description: 'Reads one bed.', inputSchema: {} }],
    }),
  ];

  expect(collectToolLoads(transcript, 2)).toBeNull();
});
