import { expect, test } from 'bun:test';
import { buildMessagesStream } from './build-messages-stream';

test('it builds the events of a text block that ends its turn', () => {
  const answer = buildMessagesStream({
    blocks: [{ type: 'text', text: 'Leeks.' }],
    stopReason: 'end_turn',
  });

  expect(answer).toStrictEqual({
    kind: 'stream',
    events: [
      {
        type: 'message_start',
        message: expect.objectContaining({
          model: 'claude-sonnet-5-5',
          usage: {
            input_tokens: 40,
            output_tokens: 1,
            cache_read_input_tokens: 0,
            cache_creation_input_tokens: 0,
            cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 },
          },
        }),
      },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Leeks.' } },
      { type: 'content_block_stop', index: 0 },
      {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn', stop_sequence: null },
        usage: { output_tokens: 9 },
      },
      { type: 'message_stop' },
    ],
  });
});

test('it sends a call input as one JSON delta', () => {
  const answer = buildMessagesStream({
    blocks: [{ type: 'tool_use', id: 'toolu_1', name: 'beds_list', input: { row: 2 } }],
    stopReason: 'tool_use',
  });

  expect(answer.events.slice(1, 4)).toStrictEqual([
    {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'tool_use', id: 'toolu_1', name: 'beds_list', input: {} },
    },
    {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'input_json_delta', partial_json: '{"row":2}' },
    },
    { type: 'content_block_stop', index: 0 },
  ]);
});

test('it leaves out the stop events when the stop reason is null', () => {
  const answer = buildMessagesStream({ blocks: [], stopReason: null });

  expect(answer.events.map((event) => event.type)).toStrictEqual(['message_start']);
});
