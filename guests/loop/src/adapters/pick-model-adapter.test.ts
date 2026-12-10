import { expect, test } from 'bun:test';
import { waitForCondition } from '@heynixie/testing';
import type { LoopHostFrame } from '@heynixie/wire/loop';
import { buildMessagesStream } from '../test-utils/build-messages-stream';
import { buildMockRequestFrame } from '../test-utils/build-mock-request-frame';
import { buildResponsesStream } from '../test-utils/build-responses-stream';
import { serveScriptedModelAPI } from '../test-utils/serve-scripted-model-api';
import { pickModelAdapter } from './pick-model-adapter';

type RequestFrame = Extract<LoopHostFrame, { type: 'request' }>;

function setupTest() {
  const abort = new AbortController();

  return {
    abort,
    requestAnswer: (frame: RequestFrame) =>
      pickModelAdapter(frame.profile).request(
        frame.input,
        frame.profile,
        abort.signal,
        frame.output,
      ),
  };
}

test.each([
  { name: 'an Anthropic API key', credential: { kind: 'api_key' as const } },
  { name: 'a Claude plan', credential: { kind: 'claude_plan' as const } },
])('it answers text that ends its turn, on $name', async (row) => {
  const ctx = setupTest();

  serveScriptedModelAPI([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Kale grows in bed 3.' }],
      stopReason: 'end_turn',
      usage: { input: 40, output: 9, cacheRead: 12, cacheWrite5m: 7, cacheWrite1h: 3 },
    }),
  ]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({ profile: { credential: row.credential } }),
  );

  expect(answer).toStrictEqual({
    type: 'answer',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: 'Kale grows in bed 3.' }],
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-sonnet-5-5' },
    },
    stop: 'end',
    usage: {
      uncachedInputTokens: 40,
      cacheReadTokens: 12,
      cacheWrite5mTokens: 7,
      cacheWrite1hTokens: 3,
      outputTokens: 9,
    },
  });
});

test.each([
  {
    stopReason: 'tool_use',
    stop: 'calls',
    calls: [
      { type: 'call', id: 'toolu_1', name: 'beds_list', input: { row: 2 } },
      { type: 'call', id: 'toolu_2', name: 'beds_water', input: { bed: 3 } },
    ],
  },
  { stopReason: 'max_tokens', stop: 'output_cap', calls: [] },
  { stopReason: 'refusal', stop: 'refusal', calls: [] },
])('it answers a Messages stop of $stopReason as $stop', async (row) => {
  const ctx = setupTest();

  serveScriptedModelAPI([
    buildMessagesStream({
      blocks: [
        { type: 'text', text: 'Checking the beds.' },
        { type: 'tool_use', id: 'toolu_1', name: 'beds_list', input: { row: 2 } },
        { type: 'tool_use', id: 'toolu_2', name: 'beds_water', input: { bed: 3 } },
      ],
      stopReason: row.stopReason,
    }),
  ]);

  const answer = await ctx.requestAnswer(buildMockRequestFrame());

  expect(answer).toStrictEqual({
    type: 'answer',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: 'Checking the beds.' }, ...row.calls],
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-sonnet-5-5' },
    },
    stop: row.stop,
    usage: expect.any(Object),
  });
});

test('it answers Messages reasoning with its signature', async () => {
  const ctx = setupTest();

  serveScriptedModelAPI([
    buildMessagesStream({
      blocks: [
        { type: 'thinking', thinking: 'Bed 3 is the kale bed.', signature: 'sig-kale' },
        { type: 'text', text: 'Kale.' },
      ],
      stopReason: 'end_turn',
    }),
  ]);

  const answer = await ctx.requestAnswer(buildMockRequestFrame());

  expect(answer).toMatchObject({
    message: {
      content: [
        { type: 'reasoning', text: 'Bed 3 is the kale bed.', signature: 'sig-kale' },
        { type: 'text', text: 'Kale.' },
      ],
    },
  });
});

test.each([
  {
    status: 400,
    body: { type: 'error', error: { type: 'invalid_request_error', message: 'too many images' } },
    error: 'invalid_request',
  },
  {
    status: 400,
    body: {
      type: 'error',
      error: { type: 'invalid_request_error', message: 'prompt is too long: 1000001 tokens' },
    },
    error: 'overflow',
  },
  {
    status: 401,
    body: { type: 'error', error: { type: 'authentication_error', message: 'invalid key' } },
    error: 'auth',
  },
])('it answers a Messages HTTP $status as failed with $error', async (row) => {
  const ctx = setupTest();

  serveScriptedModelAPI([{ kind: 'error', status: row.status, body: row.body }]);

  const answer = await ctx.requestAnswer(buildMockRequestFrame());

  expect(answer).toStrictEqual({ type: 'failed', error: row.error, detail: expect.any(String) });
});

test('it answers a Messages stream that ends early as failed with the usage it reported', async () => {
  const ctx = setupTest();

  serveScriptedModelAPI([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale gr' }], stopReason: null }),
  ]);

  const answer = await ctx.requestAnswer(buildMockRequestFrame());

  expect(answer).toStrictEqual({
    type: 'failed',
    error: 'unknown',
    detail: expect.stringContaining('message_stop'),
    usage: {
      uncachedInputTokens: 40,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 1,
    },
  });
});

test.each([
  { name: 'an Anthropic API key', profile: {} },
  {
    name: 'a ChatGPT plan',
    profile: {
      api: 'openai-responses' as const,
      model: 'gpt-6.2-sol',
      credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    },
  },
])('it answers an aborted request as failed with aborted, on $name', async (row) => {
  const ctx = setupTest();
  const api = serveScriptedModelAPI([{ kind: 'stream', events: [], isHeldOpen: true }]);
  const answering = ctx.requestAnswer(buildMockRequestFrame({ profile: row.profile }));

  await waitForCondition(() => api.requests.length > 0);

  ctx.abort.abort();

  const answer = await answering;

  expect(answer).toStrictEqual({
    type: 'failed',
    error: 'aborted',
    detail: expect.any(String),
    usage: expect.any(Object),
  });
});

test.each([
  {
    name: 'an OpenAI API key',
    credential: { kind: 'api_key' as const },
    source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
  },
  {
    name: 'a ChatGPT plan',
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    source: { provider: 'openai-codex', api: 'openai-codex-responses', model: 'gpt-6.2-sol' },
  },
])('it answers a Responses message that completes, on $name', async (row) => {
  const ctx = setupTest();

  serveScriptedModelAPI([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Kale grows in bed 3.' }],
      status: 'completed',
      usage: { input: 52, cached: 12, output: 9, reasoning: 4 },
    }),
  ]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { api: 'openai-responses', model: 'gpt-6.2-sol', credential: row.credential },
    }),
  );

  expect(answer).toStrictEqual({
    type: 'answer',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: 'Kale grows in bed 3.', signature: expect.any(String) }],
      source: row.source,
    },
    stop: 'end',
    usage: {
      uncachedInputTokens: 40,
      cacheReadTokens: 12,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 9,
      reasoningTokens: 4,
    },
  });
});

test.each([
  {
    status: 'completed' as const,
    reason: undefined,
    stop: 'calls',
    calls: [
      { type: 'call', id: 'call_1|fc_1', name: 'beds_list', input: { row: 2 } },
      { type: 'call', id: 'call_2|fc_2', name: 'beds_water', input: { bed: 3 } },
    ],
  },
  { status: 'incomplete' as const, reason: 'max_output_tokens', stop: 'output_cap', calls: [] },
  { status: 'incomplete' as const, reason: 'content_filter', stop: 'refusal', calls: [] },
])('it answers a Responses $status of $reason as $stop', async (row) => {
  const ctx = setupTest();

  serveScriptedModelAPI([
    buildResponsesStream({
      items: [
        { type: 'message', id: 'msg_1', text: 'Checking the beds.' },
        {
          type: 'function_call',
          id: 'fc_1',
          callID: 'call_1',
          name: 'beds_list',
          input: { row: 2 },
        },
        {
          type: 'function_call',
          id: 'fc_2',
          callID: 'call_2',
          name: 'beds_water',
          input: { bed: 3 },
        },
      ],
      status: row.status,
      ...(row.reason === undefined ? {} : { incompleteReason: row.reason }),
    }),
  ]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({ profile: { api: 'openai-responses', model: 'gpt-6.2-sol' } }),
  );

  expect(answer).toMatchObject({
    type: 'answer',
    message: {
      content: [{ type: 'text', text: 'Checking the beds.' }, ...row.calls],
    },
    stop: row.stop,
  });
});

test('it answers Responses reasoning with the item as its signature', async () => {
  const ctx = setupTest();

  serveScriptedModelAPI([
    buildResponsesStream({
      items: [
        { type: 'reasoning', id: 'rs_1', summary: 'Bed 3 is the kale bed.', encrypted: 'enc-kale' },
        { type: 'message', id: 'msg_1', text: 'Kale.' },
      ],
      status: 'completed',
    }),
  ]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({ profile: { api: 'openai-responses', model: 'gpt-6.2-sol' } }),
  );

  expect(answer).toMatchObject({
    message: {
      content: [
        {
          type: 'reasoning',
          text: 'Bed 3 is the kale bed.',
          signature: expect.stringContaining('enc-kale'),
        },
        { type: 'text', text: 'Kale.' },
      ],
    },
  });
});

test.each([
  {
    status: 400,
    body: { error: { type: 'invalid_request_error', code: null, message: 'bad image' } },
    error: 'invalid_request',
  },
  {
    status: 400,
    body: {
      error: {
        type: 'invalid_request_error',
        code: 'context_length_exceeded',
        message: 'Your input exceeds the context window of this model.',
      },
    },
    error: 'overflow',
  },
  {
    status: 401,
    body: { error: { type: 'invalid_request_error', code: 'invalid_api_key', message: 'bad key' } },
    error: 'auth',
  },
])('it answers a Responses HTTP $status as failed with $error', async (row) => {
  const ctx = setupTest();

  serveScriptedModelAPI([{ kind: 'error', status: row.status, body: row.body }]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({ profile: { api: 'openai-responses', model: 'gpt-6.2-sol' } }),
  );

  expect(answer).toStrictEqual({ type: 'failed', error: row.error, detail: expect.any(String) });
});

test('it answers a Responses stream that ends early as failed with its usage', async () => {
  const ctx = setupTest();

  serveScriptedModelAPI([
    buildResponsesStream({ items: [{ type: 'message', id: 'msg_1', text: 'Ka' }], status: null }),
  ]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({ profile: { api: 'openai-responses', model: 'gpt-6.2-sol' } }),
  );

  expect(answer).toStrictEqual({
    type: 'failed',
    error: 'unknown',
    detail: expect.stringContaining('terminal response event'),
    usage: expect.objectContaining({ uncachedInputTokens: 0, outputTokens: 0 }),
  });
});

test('it answers model_not_found for a model the provider package does not list', async () => {
  const ctx = setupTest();

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({ profile: { model: 'claude-garden-1' } }),
  );

  expect(answer).toStrictEqual({
    type: 'failed',
    error: 'model_not_found',
    detail: expect.stringContaining('claude-garden-1'),
  });
});

test.each([
  {
    api: 'anthropic-messages' as const,
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
  },
  { api: 'openai-responses' as const, credential: { kind: 'claude_plan' as const } },
])('it refuses a $credential.kind credential on the $api API', (row) => {
  const frame = buildMockRequestFrame({ profile: { api: row.api, credential: row.credential } });

  expect(() => pickModelAdapter(frame.profile)).toThrowWithMessage(Error, /no adapter sends/u);
});
