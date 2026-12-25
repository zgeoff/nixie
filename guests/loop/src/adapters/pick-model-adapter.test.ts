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
    credential: { kind: 'api_key' as const },
    stopReason: 'tool_use',
    stop: 'calls',
    calls: [
      { type: 'call', id: 'toolu_1', name: 'beds_list', input: { row: 2 } },
      { type: 'call', id: 'toolu_2', name: 'beds_water', input: { bed: 3 } },
    ],
  },
  {
    credential: { kind: 'api_key' as const },
    stopReason: 'max_tokens',
    stop: 'output_cap',
    calls: [],
  },
  { credential: { kind: 'api_key' as const }, stopReason: 'refusal', stop: 'refusal', calls: [] },
  {
    credential: { kind: 'claude_plan' as const },
    stopReason: 'tool_use',
    stop: 'calls',
    calls: [
      { type: 'call', id: 'toolu_1', name: 'beds_list', input: { row: 2 } },
      { type: 'call', id: 'toolu_2', name: 'beds_water', input: { bed: 3 } },
    ],
  },
  {
    credential: { kind: 'claude_plan' as const },
    stopReason: 'max_tokens',
    stop: 'output_cap',
    calls: [],
  },
  {
    credential: { kind: 'claude_plan' as const },
    stopReason: 'refusal',
    stop: 'refusal',
    calls: [],
  },
])('it answers a Messages stop of $stopReason as $stop, on $credential.kind', async (row) => {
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

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({ profile: { credential: row.credential } }),
  );

  expect(answer).toStrictEqual({
    type: 'answer',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: 'Checking the beds.' }, ...row.calls],
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-sonnet-5-5' },
    },
    stop: row.stop,
    usage: {
      uncachedInputTokens: 40,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 9,
    },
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

  expect(answer).toStrictEqual({
    type: 'answer',
    message: {
      role: 'assistant',
      content: [
        { type: 'reasoning', text: 'Bed 3 is the kale bed.', signature: 'sig-kale' },
        { type: 'text', text: 'Kale.' },
      ],
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-sonnet-5-5' },
    },
    stop: 'end',
    usage: {
      uncachedInputTokens: 40,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 9,
    },
  });
});

test.each([
  {
    name: 'an Anthropic API key',
    profile: {},
    status: 400,
    body: { type: 'error', error: { type: 'invalid_request_error', message: 'too many images' } },
    error: 'invalid_request',
  },
  {
    name: 'an Anthropic API key',
    profile: {},
    status: 400,
    body: {
      type: 'error',
      error: { type: 'invalid_request_error', message: 'prompt is too long: 1000001 tokens' },
    },
    error: 'overflow',
  },
  {
    name: 'an Anthropic API key',
    profile: {},
    status: 401,
    body: { type: 'error', error: { type: 'authentication_error', message: 'invalid key' } },
    error: 'auth',
  },
  {
    name: 'a Claude plan',
    profile: { credential: { kind: 'claude_plan' as const } },
    status: 400,
    body: { type: 'error', error: { type: 'invalid_request_error', message: 'too many images' } },
    error: 'invalid_request',
  },
  {
    name: 'a Claude plan',
    profile: { credential: { kind: 'claude_plan' as const } },
    status: 400,
    body: {
      type: 'error',
      error: { type: 'invalid_request_error', message: 'prompt is too long: 1000001 tokens' },
    },
    error: 'overflow',
  },
  {
    name: 'a Claude plan',
    profile: { credential: { kind: 'claude_plan' as const } },
    status: 401,
    body: { type: 'error', error: { type: 'authentication_error', message: 'invalid token' } },
    error: 'auth',
  },
  {
    name: 'a Claude plan behind a gateway at its spending limit',
    profile: { credential: { kind: 'claude_plan' as const } },
    status: 403,
    body: {
      type: 'error',
      error: {
        type: 'limit_reached',
        counter: 'route_day',
        route: 'allotment',
        message: 'no more today',
      },
    },
    error: 'quota',
  },
  {
    name: 'an OpenAI API key',
    profile: { api: 'openai-responses' as const, model: 'gpt-6.2-sol' },
    status: 400,
    body: { error: { type: 'invalid_request_error', code: null, message: 'bad image' } },
    error: 'invalid_request',
  },
  {
    name: 'an OpenAI API key',
    profile: { api: 'openai-responses' as const, model: 'gpt-6.2-sol' },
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
    name: 'an OpenAI API key',
    profile: { api: 'openai-responses' as const, model: 'gpt-6.2-sol' },
    status: 400,
    body: {
      error: {
        type: 'invalid_request_error',
        code: 'invalid_image',
        message: 'Invalid image; see context_length_exceeded for long inputs.',
      },
    },
    error: 'invalid_request',
  },
  {
    name: 'an OpenAI API key',
    profile: { api: 'openai-responses' as const, model: 'gpt-6.2-sol' },
    status: 401,
    body: { error: { type: 'invalid_request_error', code: 'invalid_api_key', message: 'bad key' } },
    error: 'auth',
  },
  {
    name: 'a ChatGPT plan',
    profile: {
      api: 'openai-responses' as const,
      model: 'gpt-6.2-sol',
      credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    },
    status: 400,
    body: { error: { type: 'invalid_request_error', code: null, message: 'bad image' } },
    error: 'invalid_request',
  },
  {
    name: 'a ChatGPT plan',
    profile: {
      api: 'openai-responses' as const,
      model: 'gpt-6.2-sol',
      credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    },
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
    name: 'a ChatGPT plan',
    profile: {
      api: 'openai-responses' as const,
      model: 'gpt-6.2-sol',
      credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    },
    status: 400,
    body: {
      error: {
        type: 'invalid_request_error',
        code: 'invalid_image',
        message: 'Invalid image; see context_length_exceeded for long inputs.',
      },
    },
    error: 'invalid_request',
  },
  {
    name: 'a ChatGPT plan',
    profile: {
      api: 'openai-responses' as const,
      model: 'gpt-6.2-sol',
      credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    },
    status: 401,
    body: { error: { type: 'invalid_request_error', code: 'token_expired', message: 'expired' } },
    error: 'auth',
  },
])('it answers HTTP $status as failed with $error, on $name', async (row) => {
  const ctx = setupTest();

  serveScriptedModelAPI([{ kind: 'error', status: row.status, body: row.body }]);

  const answer = await ctx.requestAnswer(buildMockRequestFrame({ profile: row.profile }));

  expect(answer).toStrictEqual({ type: 'failed', error: row.error, detail: expect.any(String) });
});

test.each([
  {
    name: 'an Anthropic API key',
    profile: {},
    error: { type: 'invalid_request_error', message: 'Too many images' },
    kind: 'invalid_request',
  },
  {
    name: 'an Anthropic API key',
    profile: {},
    error: { type: 'overloaded_error', message: 'Overloaded' },
    kind: 'overloaded',
  },
  {
    name: 'a Claude plan',
    profile: { credential: { kind: 'claude_plan' as const } },
    error: { type: 'invalid_request_error', message: 'Too many images' },
    kind: 'invalid_request',
  },
  {
    name: 'a Claude plan',
    profile: { credential: { kind: 'claude_plan' as const } },
    error: { type: 'overloaded_error', message: 'Overloaded' },
    kind: 'overloaded',
  },
])(
  'it answers a Messages stream error of $error.type as $kind with its usage, on $name',
  async (row) => {
    const ctx = setupTest();
    const started = buildMessagesStream({ blocks: [], stopReason: null });

    serveScriptedModelAPI([
      { kind: 'stream', events: [...started.events, { type: 'error', error: row.error }] },
    ]);

    const answer = await ctx.requestAnswer(buildMockRequestFrame({ profile: row.profile }));

    expect(answer).toStrictEqual({
      type: 'failed',
      error: row.kind,
      detail: JSON.stringify({ type: 'error', error: row.error }),
      usage: {
        uncachedInputTokens: 40,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 1,
      },
    });
  },
);

test.each(
  [
    { name: 'an Anthropic API key', credential: { kind: 'api_key' as const } },
    { name: 'a Claude plan', credential: { kind: 'claude_plan' as const } },
  ].flatMap((route) => [
    { ...route, lineName: 'LF', lineEnd: '\n' as const },
    { ...route, lineName: 'CR', lineEnd: '\r' as const },
    { ...route, lineName: 'CRLF', lineEnd: '\r\n' as const },
  ]),
)(
  'it answers a Messages stream that ends early as failed with the usage it reported, on $name with $lineName',
  async (row) => {
    const ctx = setupTest();

    serveScriptedModelAPI([
      {
        lineEnd: row.lineEnd,
        ...buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale gr' }], stopReason: null }),
      },
    ]);

    const answer = await ctx.requestAnswer(
      buildMockRequestFrame({ profile: { credential: row.credential } }),
    );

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
  },
);

test.each([
  { name: 'an Anthropic API key', profile: {} },
  { name: 'a Claude plan', profile: { credential: { kind: 'claude_plan' as const } } },
  {
    name: 'an OpenAI API key',
    profile: { api: 'openai-responses' as const, model: 'gpt-6.2-sol' },
  },
  {
    name: 'a ChatGPT plan',
    profile: {
      api: 'openai-responses' as const,
      model: 'gpt-6.2-sol',
      credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    },
  },
])(
  'it answers an aborted request as failed with aborted and no usage the API never reported, on $name',
  async (row) => {
    const ctx = setupTest();
    const api = serveScriptedModelAPI([{ kind: 'stream', events: [], isHeldOpen: true }]);
    const answering = ctx.requestAnswer(buildMockRequestFrame({ profile: row.profile }));

    await waitForCondition(() => api.requests.length > 0);

    ctx.abort.abort();

    const answer = await answering;

    expect(answer).toStrictEqual({ type: 'failed', error: 'aborted', detail: expect.any(String) });
  },
);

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
    credential: { kind: 'api_key' as const },
    source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
    status: 'completed' as const,
    reason: undefined,
    stop: 'calls',
    calls: [
      { type: 'call', id: 'call_1|fc_1', name: 'beds_list', input: { row: 2 } },
      { type: 'call', id: 'call_2|fc_2', name: 'beds_water', input: { bed: 3 } },
    ],
  },
  {
    credential: { kind: 'api_key' as const },
    source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
    status: 'incomplete' as const,
    reason: 'max_output_tokens',
    stop: 'output_cap',
    calls: [],
  },
  {
    credential: { kind: 'api_key' as const },
    source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
    status: 'incomplete' as const,
    reason: 'content_filter',
    stop: 'refusal',
    calls: [],
  },
  {
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    source: { provider: 'openai-codex', api: 'openai-codex-responses', model: 'gpt-6.2-sol' },
    status: 'completed' as const,
    reason: undefined,
    stop: 'calls',
    calls: [
      { type: 'call', id: 'call_1|fc_1', name: 'beds_list', input: { row: 2 } },
      { type: 'call', id: 'call_2|fc_2', name: 'beds_water', input: { bed: 3 } },
    ],
  },
  {
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    source: { provider: 'openai-codex', api: 'openai-codex-responses', model: 'gpt-6.2-sol' },
    status: 'incomplete' as const,
    reason: 'max_output_tokens',
    stop: 'output_cap',
    calls: [],
  },
  {
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    source: { provider: 'openai-codex', api: 'openai-codex-responses', model: 'gpt-6.2-sol' },
    status: 'incomplete' as const,
    reason: 'content_filter',
    stop: 'refusal',
    calls: [],
  },
])('it answers a Responses $status of $reason as $stop, on $credential.kind', async (row) => {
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
    buildMockRequestFrame({
      profile: { api: 'openai-responses', model: 'gpt-6.2-sol', credential: row.credential },
    }),
  );

  expect(answer).toStrictEqual({
    type: 'answer',
    message: {
      role: 'assistant',
      content: [
        { type: 'text', text: 'Checking the beds.', signature: expect.any(String) },
        ...row.calls,
      ],
      source: row.source,
    },
    stop: row.stop,
    usage: {
      uncachedInputTokens: 40,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 9,
      reasoningTokens: 0,
    },
  });
});

test.each(
  [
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
  ].flatMap((route) => [
    { ...route, lineName: 'LF', lineEnd: '\n' as const },
    { ...route, lineName: 'CR', lineEnd: '\r' as const },
    { ...route, lineName: 'CRLF', lineEnd: '\r\n' as const },
  ]),
)(
  'it answers a completed Responses refusal as refusal and drops its calls, on $name with $lineName',
  async (row) => {
    const ctx = setupTest();

    serveScriptedModelAPI([
      {
        lineEnd: row.lineEnd,
        ...buildResponsesStream({
          items: [
            { type: 'refusal', id: 'msg_1', refusal: 'I cannot answer.' },
            {
              type: 'function_call',
              id: 'fc_1',
              callID: 'call_1',
              name: 'beds_list',
              input: { row: 2 },
            },
          ],
          status: 'completed',
        }),
      },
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
        content: [{ type: 'text', text: 'I cannot answer.', signature: expect.any(String) }],
        source: row.source,
      },
      stop: 'refusal',
      usage: {
        uncachedInputTokens: 40,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 9,
        reasoningTokens: 0,
      },
    });
  },
);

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

  expect(answer).toStrictEqual({
    type: 'answer',
    message: {
      role: 'assistant',
      content: [
        {
          type: 'reasoning',
          text: 'Bed 3 is the kale bed.',
          signature: expect.stringContaining('enc-kale'),
        },
        { type: 'text', text: 'Kale.', signature: expect.any(String) },
      ],
      source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
    },
    stop: 'end',
    usage: {
      uncachedInputTokens: 40,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 9,
      reasoningTokens: 0,
    },
  });
});

test.each(
  [
    {
      name: 'an OpenAI API key',
      credential: { kind: 'api_key' as const },
      promptDetail: 'invalid_prompt: Unsupported input',
      imageDetail: 'invalid_image: Unsupported input',
    },
    {
      name: 'a ChatGPT plan',
      credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
      promptDetail: 'Unsupported input',
      imageDetail: 'Unsupported input',
    },
  ].flatMap((route) => [
    {
      ...route,
      code: 'invalid_prompt',
      detail: route.promptDetail,
      lineName: 'LF',
      lineEnd: '\n' as const,
    },
    {
      ...route,
      code: 'invalid_prompt',
      detail: route.promptDetail,
      lineName: 'CR',
      lineEnd: '\r' as const,
    },
    {
      ...route,
      code: 'invalid_prompt',
      detail: route.promptDetail,
      lineName: 'CRLF',
      lineEnd: '\r\n' as const,
    },
    {
      ...route,
      code: 'invalid_image',
      detail: route.imageDetail,
      lineName: 'LF',
      lineEnd: '\n' as const,
    },
  ]),
)(
  'it answers a Responses stream that failed with $code as invalid_request, with the usage it reported, on $name with $lineName',
  async (row) => {
    const ctx = setupTest();

    serveScriptedModelAPI([
      {
        kind: 'stream',
        lineEnd: row.lineEnd,
        events: [
          {
            type: 'response.failed',
            response: {
              status: 'failed',
              error: { code: row.code, message: 'Unsupported input' },
              usage: { input_tokens: 30, output_tokens: 4 },
            },
          },
        ],
      },
    ]);

    const answer = await ctx.requestAnswer(
      buildMockRequestFrame({
        profile: { api: 'openai-responses', model: 'gpt-6.2-sol', credential: row.credential },
      }),
    );

    expect(answer).toStrictEqual({
      type: 'failed',
      error: 'invalid_request',
      detail: row.detail,
      usage: {
        uncachedInputTokens: 30,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 4,
      },
    });
  },
);

test('it answers a failed response.done with usage null with no usage, on a ChatGPT plan', async () => {
  const ctx = setupTest();

  serveScriptedModelAPI([
    {
      kind: 'stream',
      events: [
        { type: 'response.created', response: { id: 'resp_loop_1', status: 'in_progress' } },
        {
          type: 'response.done',
          response: { id: 'resp_loop_1', status: 'failed', output: [], usage: null },
        },
      ],
    },
  ]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: {
        api: 'openai-responses',
        model: 'gpt-6.2-sol',
        credential: { kind: 'chatgpt_plan', accountID: 'acct-garden-1', planType: 'plus' },
      },
    }),
  );

  expect(answer).toStrictEqual({ type: 'failed', error: 'unknown', detail: expect.any(String) });
});

test('it answers a failed response.done with the usage it holds, on a ChatGPT plan', async () => {
  const ctx = setupTest();

  serveScriptedModelAPI([
    {
      kind: 'stream',
      events: [
        { type: 'response.created', response: { id: 'resp_loop_1', status: 'in_progress' } },
        {
          type: 'response.done',
          response: {
            id: 'resp_loop_1',
            status: 'failed',
            output: [],
            usage: { input_tokens: 30, output_tokens: 4 },
          },
        },
      ],
    },
  ]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: {
        api: 'openai-responses',
        model: 'gpt-6.2-sol',
        credential: { kind: 'chatgpt_plan', accountID: 'acct-garden-1', planType: 'plus' },
      },
    }),
  );

  expect(answer).toStrictEqual({
    type: 'failed',
    error: 'unknown',
    detail: expect.any(String),
    usage: {
      uncachedInputTokens: 30,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 4,
      reasoningTokens: 0,
    },
  });
});

test.each([
  { name: 'an OpenAI API key', credential: { kind: 'api_key' as const } },
  {
    name: 'a ChatGPT plan',
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
  },
])('it answers a Responses error event by its code, on $name', async (row) => {
  const ctx = setupTest();

  serveScriptedModelAPI([
    {
      kind: 'stream',
      events: [{ type: 'error', code: 'rate_limit_exceeded', message: 'slow down' }],
    },
  ]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: { api: 'openai-responses', model: 'gpt-6.2-sol', credential: row.credential },
    }),
  );

  expect(answer).toStrictEqual({
    type: 'failed',
    error: 'rate_limit',
    detail: expect.stringContaining('slow down'),
  });
});

test.each([
  { name: 'an OpenAI API key', credential: { kind: 'api_key' as const } },
  {
    name: 'a ChatGPT plan',
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
  },
])(
  'it answers a Responses stream that ends early as failed with no usage, on $name',
  async (row) => {
    const ctx = setupTest();

    serveScriptedModelAPI([
      buildResponsesStream({ items: [{ type: 'message', id: 'msg_1', text: 'Ka' }], status: null }),
    ]);

    const answer = await ctx.requestAnswer(
      buildMockRequestFrame({
        profile: { api: 'openai-responses', model: 'gpt-6.2-sol', credential: row.credential },
      }),
    );

    expect(answer).toStrictEqual({
      type: 'failed',
      error: 'unknown',
      detail: expect.stringContaining('terminal response event'),
    });
  },
);

test.each([
  {
    name: 'an Anthropic API key',
    api: 'anthropic-messages' as const,
    credential: { kind: 'api_key' as const },
  },
  {
    name: 'a Claude plan',
    api: 'anthropic-messages' as const,
    credential: { kind: 'claude_plan' as const },
  },
  {
    name: 'an OpenAI API key',
    api: 'openai-responses' as const,
    credential: { kind: 'api_key' as const },
  },
  {
    name: 'a ChatGPT plan',
    api: 'openai-responses' as const,
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
  },
])('it answers a redirect as failed and follows it nowhere, on $name', async (row) => {
  const ctx = setupTest();

  const api = serveScriptedModelAPI([
    { kind: 'redirect', status: 307, location: 'https://loop-model.test/v1/elsewhere' },
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  const answer = await ctx.requestAnswer(
    buildMockRequestFrame({
      profile: {
        api: row.api,
        model: row.api === 'openai-responses' ? 'gpt-6.2-sol' : 'claude-sonnet-5-5',
        credential: row.credential,
      },
    }),
  );

  expect({ answer, requests: api.requests.length }).toStrictEqual({
    answer: {
      type: 'failed',
      error: 'unknown',
      detail: 'the model API answered with a redirect, which the guest never follows',
    },
    requests: 1,
  });
});

test.each(
  [
    {
      name: 'an Anthropic API key',
      api: 'anthropic-messages' as const,
      credential: { kind: 'api_key' as const },
    },
    {
      name: 'a Claude plan',
      api: 'anthropic-messages' as const,
      credential: { kind: 'claude_plan' as const },
    },
    {
      name: 'an OpenAI API key',
      api: 'openai-responses' as const,
      credential: { kind: 'api_key' as const },
    },
    {
      name: 'a ChatGPT plan',
      api: 'openai-responses' as const,
      credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    },
  ].flatMap((route) => [
    { ...route, status: 400, error: 'invalid_request' as const },
    { ...route, status: 413, error: 'invalid_request' as const },
    { ...route, status: 422, error: 'invalid_request' as const },
    { ...route, status: 401, error: 'auth' as const },
  ]),
)(
  'it answers an error body of status $status past the guest limit as $error with a fixed detail, on $name',
  async (row) => {
    const ctx = setupTest();

    serveScriptedModelAPI([
      {
        kind: 'error',
        status: row.status,
        body: { error: { type: 'api_error', message: 'kale '.repeat(20_000) } },
      },
    ]);

    const answer = await ctx.requestAnswer(
      buildMockRequestFrame({
        profile: {
          api: row.api,
          model: row.api === 'openai-responses' ? 'gpt-6.2-sol' : 'claude-sonnet-5-5',
          credential: row.credential,
        },
      }),
    );

    expect(answer).toStrictEqual({
      type: 'failed',
      error: row.error,
      detail: 'the model API sent an error body past the guest limit',
    });
  },
);

test.each([
  { name: 'an Anthropic API key', credential: { kind: 'api_key' as const } },
  { name: 'a Claude plan', credential: { kind: 'claude_plan' as const } },
])(
  'it answers a Messages error event that ends the stream with no blank line by its type, on $name',
  async (row) => {
    const ctx = setupTest();

    serveScriptedModelAPI([
      {
        kind: 'stream',
        isUnended: true,
        events: [{ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }],
      },
    ]);

    const answer = await ctx.requestAnswer(
      buildMockRequestFrame({ profile: { credential: row.credential } }),
    );

    expect(answer).toStrictEqual({
      type: 'failed',
      error: 'overloaded',
      detail: expect.any(String),
    });
  },
);

test.each([
  {
    name: 'an OpenAI API key',
    credential: { kind: 'api_key' as const },
    terminal: 'response.completed',
  },
  {
    name: 'a ChatGPT plan',
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    terminal: 'response.done',
  },
])(
  'it answers a refusal that only the terminal output holds as refusal and drops its calls, on $name',
  async (row) => {
    const ctx = setupTest();

    const call = {
      type: 'function_call',
      id: 'fc_1',
      call_id: 'call_1',
      name: 'beds_list',
      arguments: '{"row":2}',
      status: 'completed',
    };

    const refusal = {
      type: 'message',
      id: 'msg_1',
      role: 'assistant',
      status: 'completed',
      content: [{ type: 'refusal', refusal: 'I cannot answer.' }],
    };

    serveScriptedModelAPI([
      {
        kind: 'stream',
        events: [
          { type: 'response.created', response: { id: 'resp_loop_1', status: 'in_progress' } },
          { type: 'response.output_item.done', output_index: 0, item: call },
          {
            type: row.terminal,
            response: {
              id: 'resp_loop_1',
              status: 'completed',
              output: [call, refusal],
              usage: { input_tokens: 40, output_tokens: 9 },
            },
          },
        ],
      },
    ]);

    const answer = await ctx.requestAnswer(
      buildMockRequestFrame({
        profile: { api: 'openai-responses', model: 'gpt-6.2-sol', credential: row.credential },
      }),
    );

    expect(answer).toMatchObject({ type: 'answer', stop: 'refusal', message: { content: [] } });
  },
);

test.each([
  { name: 'an OpenAI API key', credential: { kind: 'api_key' as const } },
  {
    name: 'a ChatGPT plan',
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
  },
])('it answers a completed response that reports no usage with no usage, on $name', async (row) => {
  const ctx = setupTest();

  serveScriptedModelAPI([
    {
      kind: 'stream',
      events: [
        { type: 'response.created', response: { id: 'resp_loop_1', status: 'in_progress' } },
        {
          type: 'response.output_item.done',
          output_index: 0,
          item: {
            type: 'message',
            id: 'msg_1',
            role: 'assistant',
            status: 'completed',
            content: [{ type: 'output_text', text: 'Kale.', annotations: [] }],
          },
        },
        {
          type: 'response.completed',
          response: { id: 'resp_loop_1', status: 'completed', output: [], usage: null },
        },
      ],
    },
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
      content: [{ type: 'text', text: 'Kale.', signature: expect.any(String) }],
      source: expect.any(Object),
    },
    stop: 'end',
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
