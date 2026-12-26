import { expect, test } from 'bun:test';
import { parseStreamEvent } from './parse-stream-event.ts';

test.each([
  {
    type: 'message_start',
    message: { id: 'msg_1', usage: { input_tokens: 40, output_tokens: 1 } },
  },
  {
    type: 'response.completed',
    response: { status: 'completed', usage: { input_tokens: 40, output_tokens: 9 } },
  },
  {
    type: 'response.incomplete',
    response: { status: 'incomplete', usage: { input_tokens: 40, output_tokens: 9 } },
  },
  {
    type: 'response.done',
    response: { status: 'completed', usage: { input_tokens: 40, output_tokens: 9 } },
  },
])('it reads $type that holds its counts as reported usage', (event) => {
  expect(parseStreamEvent(event)).toStrictEqual([{ kind: 'usage' }]);
});

test.each([
  { name: 'message_start with no usage', event: { type: 'message_start', message: { id: 'm' } } },
  {
    name: 'message_start with usage of no counts',
    event: { type: 'message_start', message: { usage: { input_tokens: null } } },
  },
  {
    name: 'response.done with usage null',
    event: { type: 'response.done', response: { status: 'failed', usage: null, hasOutput: false } },
  },
  {
    name: 'response.completed with no usage',
    event: { type: 'response.completed', response: { status: 'completed' } },
  },
  { name: 'response.incomplete with no response', event: { type: 'response.incomplete' } },
])('it reads $name as no reported usage', (row) => {
  expect(parseStreamEvent(row.event)).toStrictEqual([]);
});

test.each([
  { type: 'response.refusal.delta', output_index: 0, delta: 'I cannot' },
  {
    type: 'response.output_item.done',
    output_index: 0,
    item: { type: 'message', content: [{ type: 'refusal', refusal: 'I cannot answer.' }] },
  },
])('it reads $type that holds a refusal as a refusal', (event) => {
  expect(parseStreamEvent(event)).toStrictEqual([{ kind: 'refusal' }]);
});

test.each([
  {
    type: 'response.completed',
    usage: { input_tokens: 40, output_tokens: 9 },
    expected: [{ kind: 'usage' }, { kind: 'refusal' }],
  },
  { type: 'response.done', usage: null, expected: [{ kind: 'refusal' }] },
  {
    type: 'response.completed',
    usage: { input_tokens: '40', output_tokens: 9 },
    expected: [{ kind: 'refusal' }],
  },
])('it reads a refusal in the output of $type, with usage $usage', (row) => {
  const event = {
    type: row.type,
    response: {
      status: 'completed',
      usage: row.usage,
      output: [
        { type: 'function_call', call_id: 'call_1', name: 'beds_list', arguments: '{}' },
        { type: 'message', content: [{ type: 'refusal', refusal: 'I cannot answer.' }] },
      ],
    },
  };

  expect(parseStreamEvent(event)).toStrictEqual(row.expected);
});

test('it reads the usage of a terminal event whose output holds a malformed item', () => {
  const event = {
    type: 'response.completed',
    response: {
      status: 'completed',
      usage: { input_tokens: 40, output_tokens: 9 },
      output: [{ type: 7 }, 'kale'],
    },
  };

  expect(parseStreamEvent(event)).toStrictEqual([{ kind: 'usage' }]);
});

test('it reads a refusal in a terminal output that also holds a malformed item', () => {
  const event = {
    type: 'response.done',
    response: {
      status: 'completed',
      usage: null,
      output: [
        { type: 7 },
        { type: 'message', content: [{ type: 'refusal', refusal: 'I cannot answer.' }] },
      ],
    },
  };

  expect(parseStreamEvent(event)).toStrictEqual([{ kind: 'refusal' }]);
});

test('it reads a failed response with its code and usage', () => {
  const event = {
    type: 'response.failed',
    response: {
      status: 'failed',
      error: { code: 'invalid_prompt', message: 'Unsupported input' },
      usage: {
        input_tokens: 30,
        input_tokens_details: { cached_tokens: 10 },
        output_tokens: 4,
        output_tokens_details: { reasoning_tokens: 2 },
      },
    },
  };

  expect(parseStreamEvent(event)).toStrictEqual([
    {
      kind: 'failed',
      error: { status: null, code: 'invalid_prompt', message: 'Unsupported input' },
      usage: { inputTokens: 20, cacheReadTokens: 10, cacheWriteTokens: 0, outputTokens: 4 },
      hasOutput: false,
    },
  ]);
});

test('it reads a failed response with no usage as a failure with no usage', () => {
  const event = { type: 'response.failed', response: { status: 'failed', error: null } };

  expect(parseStreamEvent(event)).toStrictEqual([
    {
      kind: 'failed',
      error: { status: null, code: null, message: '' },
      usage: null,
      hasOutput: false,
    },
  ]);
});

test.each([
  {
    name: 'its own fields',
    event: { type: 'error', code: 'rate_limit_exceeded', message: 'slow down' },
    error: { status: null, code: 'rate_limit_exceeded', message: 'slow down' },
  },
  {
    name: 'a nested error',
    event: { type: 'error', error: { type: 'usage_limit_reached', message: 'plan limit' } },
    error: { status: null, code: 'usage_limit_reached', message: 'plan limit' },
  },
])('it reads an error event with $name', (row) => {
  expect(parseStreamEvent(row.event)).toStrictEqual([
    { kind: 'failed', error: row.error, usage: null, hasOutput: false },
  ]);
});

test.each([
  { name: 'a text delta', event: { type: 'response.output_text.delta', delta: 'Kale' } },
  {
    name: 'a message with no refusal',
    event: {
      type: 'response.output_item.done',
      item: { type: 'message', content: [{ type: 'output_text', text: 'Kale.' }] },
    },
  },
  { name: 'a value that is no event', event: 'kale' },
])('it reads $name as nothing', (row) => {
  expect(parseStreamEvent(row.event)).toStrictEqual([]);
});

test('it reads a failed response of the wrong shape as a failure with no code', () => {
  expect(parseStreamEvent({ type: 'response.failed', response: 7 })).toStrictEqual([
    {
      kind: 'failed',
      error: { status: null, code: null, message: '' },
      usage: null,
      hasOutput: false,
    },
  ]);
});
