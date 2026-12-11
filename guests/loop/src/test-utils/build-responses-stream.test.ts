import { expect, test } from 'bun:test';
import { buildResponsesStream } from './build-responses-stream';

test('it builds the events of a message that completes', () => {
  const answer = buildResponsesStream({
    items: [{ type: 'message', id: 'msg_1', text: 'Beans.' }],
    status: 'completed',
  });

  const message = {
    type: 'message',
    id: 'msg_1',
    role: 'assistant',
    status: 'completed',
    content: [{ type: 'output_text', text: 'Beans.', annotations: [] }],
  };

  expect(answer).toStrictEqual({
    kind: 'stream',
    events: [
      { type: 'response.created', response: { id: 'resp_loop_1', status: 'in_progress' } },
      { type: 'response.output_item.done', output_index: 0, item: message },
      {
        type: 'response.completed',
        response: {
          id: 'resp_loop_1',
          status: 'completed',
          incomplete_details: null,
          output: [message],
          usage: {
            input_tokens: 40,
            input_tokens_details: { cached_tokens: 0 },
            output_tokens: 9,
            output_tokens_details: { reasoning_tokens: 0 },
            total_tokens: 49,
          },
        },
      },
    ],
  });
});

test('it names the reason of an incomplete response', () => {
  const answer = buildResponsesStream({
    items: [],
    status: 'incomplete',
    incompleteReason: 'max_output_tokens',
  });

  expect(answer.events.at(-1)).toMatchObject({
    type: 'response.incomplete',
    response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } },
  });
});

test('it sends a call input as its JSON arguments', () => {
  const answer = buildResponsesStream({
    items: [
      { type: 'function_call', id: 'fc_1', callID: 'call_1', name: 'beds_list', input: { row: 2 } },
    ],
    status: null,
  });

  expect(answer.events).toStrictEqual([
    { type: 'response.created', response: { id: 'resp_loop_1', status: 'in_progress' } },
    {
      type: 'response.output_item.done',
      output_index: 0,
      item: {
        type: 'function_call',
        id: 'fc_1',
        call_id: 'call_1',
        name: 'beds_list',
        arguments: '{"row":2}',
        status: 'completed',
      },
    },
  ]);
});
