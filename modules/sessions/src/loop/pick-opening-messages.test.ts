import { expect, test } from 'bun:test';
import type { InputMessage } from '@heynixie/wire/loop';
import { pickOpeningMessages } from './pick-opening-messages';

test.each<{ row: string; messages: InputMessage[]; expected: InputMessage[] }>([
  {
    row: 'ends the first message with the block',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'The log.' }] }],
    expected: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'The log.' },
          {
            type: 'text',
            text: 'Deferred tools. You cannot call one of these until mcp__nixie__tool_search loads it:\n- mcp__nixie__seeds_order',
          },
        ],
      },
    ],
  },
  {
    row: 'gives an empty opening a message that holds the block alone',
    messages: [],
    expected: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Deferred tools. You cannot call one of these until mcp__nixie__tool_search loads it:\n- mcp__nixie__seeds_order',
          },
        ],
      },
    ],
  },
])('it $row', (testCase) => {
  const tools = [
    { name: 'mcp__nixie__beds_read', description: 'Reads one bed.', inputSchema: {} },
    {
      name: 'mcp__nixie__seeds_order',
      description: 'Orders seeds.',
      inputSchema: {},
      isDeferred: true as const,
    },
  ];

  expect(pickOpeningMessages(testCase.messages, tools)).toStrictEqual(testCase.expected);
});

test('it leaves the messages of an opening that defers no tool as they are', () => {
  const messages: InputMessage[] = [
    { role: 'user', content: [{ type: 'text', text: 'The log.' }] },
  ];

  const tools = [{ name: 'mcp__nixie__beds_read', description: 'Reads one bed.', inputSchema: {} }];

  expect(pickOpeningMessages(messages, tools)).toStrictEqual(messages);
});
