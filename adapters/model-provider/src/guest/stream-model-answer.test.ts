import { expect, test } from 'bun:test';
import { isRecord } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { CREDENTIAL_STAND_IN } from '../constants.ts';
import { buildMessagesStream } from '../test-utils/build-messages-stream.ts';
import { buildResponsesStream } from '../test-utils/build-responses-stream.ts';
import { buildScriptedFetch } from '../test-utils/build-scripted-fetch.ts';
import type { ScriptedAnswer } from '../test-utils/build-scripted-fetch.ts';
import type { ModelEvent, ModelRequest, ProviderCredential, ProviderProfile } from '../types.ts';
import { streamModelAnswer } from './stream-model-answer.ts';

function setupTest(answers: readonly ScriptedAnswer[]) {
  const scripted = buildScriptedFetch(answers);

  const abort = new AbortController();

  const request: ModelRequest = {
    cacheKey: 'thread-garden',
    system: 'You help with the garden.',
    tools: [
      {
        name: 'notes_write',
        description: 'Writes a note.',
        inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
      },
    ],
    messages: [{ role: 'user', text: 'What should I plant in March?' }],
  };

  const baseURL = 'https://model.test';

  const messagesProfile = (credential: ProviderCredential): ProviderProfile => ({
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    baseURL,
    credential,
    effort: 'medium',
    cacheLifetime: 'short',
  });

  const responsesProfile = (credential: ProviderCredential): ProviderProfile => ({
    api: 'openai-responses',
    model: 'gpt-5.5',
    baseURL: `${baseURL}/v1`,
    credential,
    effort: 'medium',
    cacheLifetime: 'short',
  });

  const readEvents = async (profile: ProviderProfile): Promise<ModelEvent[]> => {
    const events: ModelEvent[] = [];

    for await (const event of streamModelAnswer(profile, request, scripted.send, abort.signal)) {
      events.push(event);
    }

    return events;
  };

  const readRequestEvents = async (
    profile: ProviderProfile,
    modelRequest: ModelRequest,
  ): Promise<ModelEvent[]> => {
    const events: ModelEvent[] = [];

    for await (const event of streamModelAnswer(
      profile,
      modelRequest,
      scripted.send,
      abort.signal,
    )) {
      events.push(event);
    }

    return events;
  };

  // A message with 2 pictures between its words, and a tool's result with 1.
  const pictured: ModelRequest = {
    ...request,
    messages: [
      {
        role: 'user',
        text: 'Which is a fern?\n<dropped-image n="1"/>\n<dropped-image n="2"/>\nTell me.',
        pictures: [
          {
            marker: '<dropped-image n="1"/>',
            mediaType: 'image/png',
            data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          },
          { marker: '<dropped-image n="2"/>', mediaType: 'image/jpeg', data: 'Qg==' },
        ],
      },
      {
        role: 'assistant',
        content: [{ type: 'tool-use', id: 'call_1', name: 'notes_write', input: {} }],
        source: { provider: 'scripted', api: 'scripted', model: 'scripted' },
      },
      {
        role: 'result',
        toolUseID: 'call_1',
        name: 'notes_write',
        isError: false,
        text: 'Here it is.',
        pictures: [{ mediaType: 'image/webp', data: 'Qw==' }],
      },
    ],
  };

  return {
    scripted,
    request,
    abort,
    messagesProfile,
    responsesProfile,
    readEvents,
    readRequestEvents,
    pictured,
  };
}

test('it keeps the default tool choice on Messages requests', async () => {
  const ctx = setupTest([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Sow in spring.' }],
      stopReason: 'end_turn',
    }),
  ]);

  await ctx.readEvents(ctx.messagesProfile({ kind: 'api_key' }));

  const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? 'null');

  expect(isRecord(body) && [body['tool_choice'], body['tools']]).toStrictEqual([
    undefined,
    expect.arrayContaining([expect.objectContaining({ name: 'notes_write' })]),
  ]);
});

test('it sizes a plan request from measured usage and reports its output limit', async () => {
  const ctx = setupTest([
    buildResponsesStream({
      items: [],
      status: 'incomplete',
      incompleteReason: 'max_output_tokens',
    }),
  ]);

  const request = ctx.request;

  const events = await ctx.readRequestEvents(
    {
      ...ctx.responsesProfile({ kind: 'chatgpt_plan', accountID: 'garden', planType: 'plus' }),
      model: 'gpt-6.3-astra',
    },
    {
      ...request,
      messages: [
        ...request.messages,
        {
          role: 'assistant',
          content: [{ type: 'text', text: 'Spring.' }],
          source: {
            provider: 'openai-codex',
            api: 'openai-codex-responses',
            model: 'gpt-6.3-astra',
          },
          contextTokens: 260_000,
        },
        { role: 'user', text: 'Sum up.' },
      ],
    },
  );

  const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? 'null');
  const answer = events.at(-1);
  const tool = expect.objectContaining({ name: 'notes_write' });
  const added = expect.objectContaining({ type: 'additional_tools', tools: [tool] });

  expect({
    choice: isRecord(body) && body['tool_choice'],
    input: isRecord(body) && body['input'],
    limit: isRecord(body) && body['max_output_tokens'],
    reported: answer?.kind === 'answer' && answer.maxTokens,
  }).toStrictEqual({
    choice: 'auto',
    input: expect.arrayContaining([added]),
    limit: 7902,
    reported: 7902,
  });
});

test('it streams a Messages answer as text deltas, then the answer with the reported usage', async () => {
  const ctx = setupTest([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Peas and spinach.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const events = await ctx.readEvents(ctx.messagesProfile({ kind: 'api_key' }));

  expect(events).toStrictEqual([
    { kind: 'text-delta', text: 'Peas and spinach.' },
    {
      kind: 'answer',
      maxTokens: expect.any(Number),
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'Peas and spinach.' }],
        source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-haiku-5-5' },
      },
      stop: 'end',
      usage: { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 9 },
    },
  ]);
});

test('it sends the API key stand-in in x-api-key and never a real key', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.readEvents(ctx.messagesProfile({ kind: 'api_key' }));

  const [request] = ctx.scripted.requests;

  expect({ url: request?.url, key: request?.headers['x-api-key'] }).toStrictEqual({
    url: 'https://model.test/v1/messages?beta=true',
    key: CREDENTIAL_STAND_IN,
  });
});

test('it sends a Claude plan login as a bearer stand-in in the plan request shape', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.readEvents(ctx.messagesProfile({ kind: 'claude_plan' }));

  const [request] = ctx.scripted.requests;

  expect({
    authorization: request?.headers['authorization'],
    key: request?.headers['x-api-key'],
  }).toStrictEqual({
    authorization: `Bearer sk-ant-oat-${CREDENTIAL_STAND_IN}`,
    key: undefined,
  });
});

test('it returns a tool use with its JSON input when the model stops for tools', async () => {
  const ctx = setupTest([
    buildMessagesStream({
      blocks: [
        { type: 'tool_use', id: 'toolu_1', name: 'notes_write', input: { text: 'sow peas' } },
      ],
      stopReason: 'tool_use',
    }),
  ]);

  const events = await ctx.readEvents(ctx.messagesProfile({ kind: 'api_key' }));

  expect(events.at(-1)).toStrictEqual({
    kind: 'answer',
    maxTokens: expect.any(Number),
    stop: 'tool_uses',
    message: {
      role: 'assistant',
      content: [
        { type: 'tool-use', id: 'toolu_1', name: 'notes_write', input: { text: 'sow peas' } },
      ],
      source: expect.any(Object),
    },
    usage: expect.any(Object),
  });
});

test.each([
  {
    status: 400,
    body: {
      error: {
        type: 'invalid_request_error',
        message: 'prompt is too long: 213462 tokens > 200000 maximum',
      },
    },
    error: 'overflow',
  },
  {
    status: 401,
    body: { error: { type: 'authentication_error', message: 'invalid x-api-key' } },
    error: 'auth',
  },
  {
    status: 429,
    body: { error: { type: 'rate_limit_error', message: 'slow down' } },
    error: 'rate_limit',
  },
  {
    status: 529,
    body: { error: { type: 'overloaded_error', message: 'Overloaded' } },
    error: 'overloaded',
  },
])('it reads an HTTP $status error response as $error', async (row) => {
  const ctx = setupTest([{ kind: 'error', status: row.status, body: row.body }]);

  const events = await ctx.readEvents(ctx.messagesProfile({ kind: 'api_key' }));

  expect(events).toMatchObject([{ kind: 'failed', error: row.error }]);
});

test('it never follows a redirect, so the body never reaches another host', async () => {
  const ctx = setupTest([
    { kind: 'redirect', status: 307, location: 'https://elsewhere.test/v1/messages' },
  ]);

  const events = await ctx.readEvents(ctx.messagesProfile({ kind: 'api_key' }));

  expect({ events, sent: ctx.scripted.requests.length }).toMatchObject({
    events: [
      {
        kind: 'failed',
        detail: 'the model API answered with a redirect, which nixie never follows',
      },
    ],
    sent: 1,
  });
});

test('it streams a Responses answer, and counts cached tokens apart from the input', async () => {
  const ctx = setupTest([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Kale.' }],
      status: 'completed',
      usage: { input: 100, cached: 60, output: 9, reasoning: 0 },
    }),
  ]);

  const events = await ctx.readEvents(ctx.responsesProfile({ kind: 'api_key' }));

  expect(events).toMatchObject([
    { kind: 'text-delta', text: 'Kale.' },
    {
      kind: 'answer',
      stop: 'end',
      message: { content: [{ type: 'text', text: 'Kale.' }] },
      usage: { inputTokens: 40, cacheReadTokens: 60, cacheWriteTokens: 0, outputTokens: 9 },
    },
  ]);
});

test('it reads a Responses refusal as a refusal stop', async () => {
  const ctx = setupTest([
    buildResponsesStream({
      items: [{ type: 'refusal', id: 'msg_1', refusal: 'I cannot help.' }],
      status: 'completed',
    }),
  ]);

  const events = await ctx.readEvents(ctx.responsesProfile({ kind: 'api_key' }));

  expect(events.at(-1)).toMatchObject({ kind: 'answer', stop: 'refusal' });
});

test("it sends a ChatGPT plan request as plain JSON to the gateway's responses path", async () => {
  const ctx = setupTest([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Kale.' }],
      status: 'completed',
    }),
  ]);

  const events = await ctx.readEvents({
    ...ctx.responsesProfile({ kind: 'chatgpt_plan', accountID: 'acct-garden-1', planType: 'plus' }),
    model: 'gpt-6.2-sol',
  });

  const [request] = ctx.scripted.requests;
  const token = (request?.headers['authorization'] ?? '').replace(/^Bearer /u, '');
  const [, payload, signature] = token.split('.');
  const body: unknown = JSON.parse(request?.body ?? '{}');
  const claims: unknown = JSON.parse(atob(payload ?? ''));

  expect({
    url: request?.url,
    accountHeader: request?.headers['chatgpt-account-id'],
    encoding: request?.headers['content-encoding'],
    body,
    claims,
    signature,
    last: events.at(-1),
  }).toMatchObject({
    url: 'https://model.test/v1/responses',
    accountHeader: undefined,
    encoding: undefined,
    body: { store: false },
    claims: {
      'https://api.openai.com/auth': {
        chatgpt_account_id: 'acct-garden-1',
        chatgpt_plan_type: 'plus',
      },
    },
    signature: CREDENTIAL_STAND_IN,
    last: { kind: 'answer', stop: 'end' },
  });
});

test('it asks for Claude Opus 5.6 at the effort of the profile', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  const events = await ctx.readEvents({
    ...ctx.messagesProfile({ kind: 'claude_plan' }),
    model: 'claude-opus-5-6',
  });

  const bodies = ctx.scripted.requests.map((request): unknown => JSON.parse(request.body));

  expect({ events, bodies }).toStrictEqual({
    events: [
      { kind: 'text-delta', text: 'Kale.' },
      {
        kind: 'answer',
        maxTokens: expect.any(Number),
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'Kale.' }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-opus-5-6' },
        },
        stop: 'end',
        usage: { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 9 },
      },
    ],
    bodies: [
      {
        model: 'claude-opus-5-6',
        max_tokens: 128_000,
        stream: true,
        thinking: {
          type: 'adaptive',
          display: 'summarized',
          block_binding: { prefix_mismatch_behavior: 'drop_block' },
        },
        output_config: { effort: 'low' },
        system: [
          { type: 'text', text: expect.any(String), cache_control: { type: 'ephemeral' } },
          {
            type: 'text',
            text: 'You help with the garden.',
            cache_control: { type: 'ephemeral' },
          },
        ],
        tools: [
          {
            name: 'notes_write',
            description: 'Writes a note.',
            input_schema: {
              type: 'object',
              properties: { text: { type: 'string' } },
              required: [],
            },
            eager_input_streaming: true,
            cache_control: { type: 'ephemeral' },
          },
          {
            name: '__pi_deferred_placeholder__',
            description: expect.any(String),
            input_schema: { type: 'object', properties: {}, required: [] },
            defer_loading: true,
          },
        ],
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'What should I plant in March?',
                cache_control: { type: 'ephemeral' },
              },
            ],
          },
          { role: 'system', content: [], output_config: { effort: 'medium' } },
        ],
      },
    ],
  });
});

test('it answers a model the provider package does not list as model_not_found, and sends nothing', async () => {
  const ctx = setupTest([]);

  const events = await ctx.readEvents({
    ...ctx.messagesProfile({ kind: 'api_key' }),
    model: 'claude-garden-0',
  });

  expect({ events, sent: ctx.scripted.requests.length }).toMatchObject({
    events: [{ kind: 'failed', error: 'model_not_found' }],
    sent: 0,
  });
});

test('it ends a stream the caller aborts with a failure that keeps the usage reported so far', async () => {
  const ctx = setupTest([
    {
      ...buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas' }], stopReason: null }),
      isHeldOpen: true,
    },
  ]);

  const events: ModelEvent[] = [];

  for await (const event of streamModelAnswer(
    ctx.messagesProfile({ kind: 'api_key' }),
    {
      cacheKey: 'thread-garden',
      system: '',
      tools: [],
      messages: [{ role: 'user', text: 'Tell me a long story.' }],
    },
    ctx.scripted.send,
    ctx.abort.signal,
  )) {
    events.push(event);

    if (event.kind === 'text-delta') {
      ctx.abort.abort();
    }
  }

  expect(events.at(-1)).toStrictEqual({
    kind: 'failed',
    error: 'unknown',
    detail: 'the request was stopped',
    usage: { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1 },
  });
});

test("it sends the profile's maxTokens as the answer's output limit", async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.readEvents({ ...ctx.messagesProfile({ kind: 'api_key' }), maxTokens: 256 });

  const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');

  expect(body).toMatchObject({ max_tokens: 256 });
});

test.each([
  { profile: 256, request: 64, sent: 64 },
  { profile: 64, request: 256, sent: 64 },
])(
  "it sends the smaller of the profile's limit of $profile and the request's of $request",
  async (row) => {
    const ctx = setupTest([
      buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
    ]);

    await ctx.readRequestEvents(
      { ...ctx.messagesProfile({ kind: 'api_key' }), maxTokens: row.profile },
      {
        cacheKey: 'ask-1',
        system: 'Name a vegetable.',
        tools: [],
        messages: [{ role: 'user', text: 'One word.' }],
        maxTokens: row.request,
      },
    );

    const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');

    expect(body).toMatchObject({ max_tokens: row.sent });
  },
);

test.each([
  { limit: 64, sent: { max_tokens: 64, thinking: { type: 'disabled' } } },
  { limit: 4096, sent: { max_tokens: 4096, thinking: { type: 'enabled', budget_tokens: 3072 } } },
])(
  "it keeps a model's thinking inside a request's limit of $limit when the model thinks to a budget",
  async (row) => {
    const ctx = setupTest([
      buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
    ]);

    await ctx.readRequestEvents(
      { ...ctx.messagesProfile({ kind: 'api_key' }), model: 'claude-haiku-4-5' },
      {
        cacheKey: 'ask-1',
        system: 'Name a vegetable.',
        tools: [],
        messages: [{ role: 'user', text: 'One word.' }],
        maxTokens: row.limit,
      },
    );

    const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');

    expect(body).toMatchObject(row.sent);
  },
);

test.each([
  {
    credential: { kind: 'api_key' as const },
    stopReason: 'max_tokens',
    stop: 'output_cap',
    toolUses: [],
  },
  {
    credential: { kind: 'api_key' as const },
    stopReason: 'refusal',
    stop: 'refusal',
    toolUses: [],
  },
  {
    credential: { kind: 'claude_plan' as const },
    stopReason: 'tool_use',
    stop: 'tool_uses',
    toolUses: [{ type: 'tool-use', id: 'toolu_1', name: 'beds_list', input: { row: 2 } }],
  },
  {
    credential: { kind: 'claude_plan' as const },
    stopReason: 'max_tokens',
    stop: 'output_cap',
    toolUses: [],
  },
  {
    credential: { kind: 'claude_plan' as const },
    stopReason: 'refusal',
    stop: 'refusal',
    toolUses: [],
  },
])('it answers a Messages stop of $stopReason as $stop, on $credential.kind', async (row) => {
  const ctx = setupTest([
    buildMessagesStream({
      blocks: [
        { type: 'text', text: 'Checking the beds.' },
        { type: 'tool_use', id: 'toolu_1', name: 'beds_list', input: { row: 2 } },
      ],
      stopReason: row.stopReason,
    }),
  ]);

  const events = await ctx.readEvents(ctx.messagesProfile(row.credential));

  expect(events.at(-1)).toStrictEqual({
    kind: 'answer',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: 'Checking the beds.' }, ...row.toolUses],
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-haiku-5-5' },
    },
    stop: row.stop,
    maxTokens: 128_000,
    usage: { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 9 },
  });
});

test('it answers Messages reasoning with its signature', async () => {
  const ctx = setupTest([
    buildMessagesStream({
      blocks: [
        { type: 'thinking', thinking: 'Bed 3 is the kale bed.', signature: 'sig-kale' },
        { type: 'text', text: 'Kale.' },
      ],
      stopReason: 'end_turn',
    }),
  ]);

  const events = await ctx.readEvents(ctx.messagesProfile({ kind: 'api_key' }));

  expect(events.at(-1)).toStrictEqual({
    kind: 'answer',
    maxTokens: expect.any(Number),
    message: {
      role: 'assistant',
      content: [
        { type: 'reasoning', text: 'Bed 3 is the kale bed.', signature: 'sig-kale' },
        { type: 'text', text: 'Kale.' },
      ],
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-haiku-5-5' },
    },
    stop: 'end',
    usage: { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 9 },
  });
});

test.each([
  {
    credential: { kind: 'api_key' as const },
    status: 400,
    body: { type: 'error', error: { type: 'invalid_request_error', message: 'too many images' } },
    error: 'invalid_request',
  },
  {
    credential: { kind: 'claude_plan' as const },
    status: 400,
    body: { type: 'error', error: { type: 'invalid_request_error', message: 'too many images' } },
    error: 'invalid_request',
  },
  {
    credential: { kind: 'claude_plan' as const },
    status: 400,
    body: {
      type: 'error',
      error: { type: 'invalid_request_error', message: 'prompt is too long: 1000001 tokens' },
    },
    error: 'overflow',
  },
  {
    credential: { kind: 'claude_plan' as const },
    status: 401,
    body: { type: 'error', error: { type: 'authentication_error', message: 'invalid token' } },
    error: 'auth',
  },
])('it reads a Messages HTTP $status error as $error, on $credential.kind', async (row) => {
  const ctx = setupTest([{ kind: 'error', status: row.status, body: row.body }]);

  const events = await ctx.readEvents(ctx.messagesProfile(row.credential));

  expect(events).toStrictEqual([{ kind: 'failed', error: row.error, detail: expect.any(String) }]);
});

test.each([
  {
    credential: { kind: 'api_key' as const },
    status: 400,
    body: { error: { type: 'invalid_request_error', code: null, message: 'bad image' } },
    error: 'invalid_request',
  },
  {
    credential: { kind: 'api_key' as const },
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
    credential: { kind: 'api_key' as const },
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
    credential: { kind: 'api_key' as const },
    status: 401,
    body: { error: { type: 'invalid_request_error', code: 'invalid_api_key', message: 'bad key' } },
    error: 'auth',
  },
  {
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    status: 400,
    body: { error: { type: 'invalid_request_error', code: null, message: 'bad image' } },
    error: 'invalid_request',
  },
  {
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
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
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    status: 401,
    body: { error: { type: 'invalid_request_error', code: 'token_expired', message: 'expired' } },
    error: 'auth',
  },
])('it reads a Responses HTTP $status error as $error, on $credential.kind', async (row) => {
  const ctx = setupTest([{ kind: 'error', status: row.status, body: row.body }]);

  const events = await ctx.readEvents({
    ...ctx.responsesProfile(row.credential),
    model: 'gpt-6.2-sol',
  });

  expect(events).toStrictEqual([{ kind: 'failed', error: row.error, detail: expect.any(String) }]);
});

test.each([
  {
    credential: { kind: 'api_key' as const },
    error: { type: 'invalid_request_error', message: 'Too many images' },
    kind: 'invalid_request',
  },
  {
    credential: { kind: 'api_key' as const },
    error: { type: 'overloaded_error', message: 'Overloaded' },
    kind: 'overloaded',
  },
  {
    credential: { kind: 'claude_plan' as const },
    error: { type: 'overloaded_error', message: 'Overloaded' },
    kind: 'overloaded',
  },
])(
  'it answers a Messages stream error of $error.type as $kind with its usage, on $credential.kind',
  async (row) => {
    const started = buildMessagesStream({ blocks: [], stopReason: null });

    const ctx = setupTest([
      { kind: 'stream', events: [...started.events, { type: 'error', error: row.error }] },
    ]);

    const events = await ctx.readEvents(ctx.messagesProfile(row.credential));

    expect(events.at(-1)).toStrictEqual({
      kind: 'failed',
      error: row.kind,
      detail: expect.any(String),
      usage: { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1 },
    });
  },
);

test.each(
  [{ kind: 'api_key' as const }, { kind: 'claude_plan' as const }].flatMap((credential) => [
    { credential, lineName: 'LF', lineEnd: '\n' as const },
    { credential, lineName: 'CR', lineEnd: '\r' as const },
    { credential, lineName: 'CRLF', lineEnd: '\r\n' as const },
  ]),
)(
  'it answers a Messages stream that ends early as failed with the usage it reported, on $credential.kind with $lineName',
  async (row) => {
    const ctx = setupTest([
      {
        lineEnd: row.lineEnd,
        ...buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale gr' }], stopReason: null }),
      },
    ]);

    const events = await ctx.readEvents(ctx.messagesProfile(row.credential));

    expect(events.at(-1)).toStrictEqual({
      kind: 'failed',
      error: 'unknown',
      detail: 'the model API ended before its answer was whole',
      usage: { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1 },
    });
  },
);

test.each([{ kind: 'api_key' as const }, { kind: 'claude_plan' as const }])(
  'it answers a Messages error event that ends the stream with no blank line by its type, on $kind',
  async (credential) => {
    const ctx = setupTest([
      {
        kind: 'stream',
        isUnended: true,
        events: [{ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }],
      },
    ]);

    const events = await ctx.readEvents(ctx.messagesProfile(credential));

    expect(events).toStrictEqual([
      { kind: 'failed', error: 'overloaded', detail: expect.any(String), isFree: true },
    ]);
  },
);

test.each([
  {
    credential: { kind: 'api_key' as const },
    source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
  },
  {
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    source: { provider: 'openai-codex', api: 'openai-codex-responses', model: 'gpt-6.2-sol' },
  },
])('it answers a Responses message that completes, on $credential.kind', async (row) => {
  const ctx = setupTest([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Kale grows in bed 3.' }],
      status: 'completed',
      usage: { input: 52, cached: 12, output: 9, reasoning: 4 },
    }),
  ]);

  const events = await ctx.readEvents({
    ...ctx.responsesProfile(row.credential),
    model: 'gpt-6.2-sol',
  });

  expect(events.at(-1)).toStrictEqual({
    kind: 'answer',
    maxTokens: expect.any(Number),
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: 'Kale grows in bed 3.', signature: expect.any(String) }],
      source: row.source,
    },
    stop: 'end',
    usage: { inputTokens: 40, cacheReadTokens: 12, cacheWriteTokens: 0, outputTokens: 9 },
  });
});

test.each([
  {
    credential: { kind: 'api_key' as const },
    status: 'completed' as const,
    reason: undefined,
    stop: 'tool_uses',
    toolUses: [{ type: 'tool-use', id: 'call_1|fc_1', name: 'beds_list', input: { row: 2 } }],
  },
  {
    credential: { kind: 'api_key' as const },
    status: 'incomplete' as const,
    reason: 'max_output_tokens',
    stop: 'output_cap',
    toolUses: [],
  },
  {
    credential: { kind: 'api_key' as const },
    status: 'incomplete' as const,
    reason: 'content_filter',
    stop: 'refusal',
    toolUses: [],
  },
  {
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    status: 'completed' as const,
    reason: undefined,
    stop: 'tool_uses',
    toolUses: [{ type: 'tool-use', id: 'call_1|fc_1', name: 'beds_list', input: { row: 2 } }],
  },
  {
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    status: 'incomplete' as const,
    reason: 'max_output_tokens',
    stop: 'output_cap',
    toolUses: [],
  },
  {
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    status: 'incomplete' as const,
    reason: 'content_filter',
    stop: 'refusal',
    toolUses: [],
  },
])('it answers a Responses $status of $reason as $stop, on $credential.kind', async (row) => {
  const ctx = setupTest([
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
      ],
      status: row.status,
      ...(row.reason === undefined ? {} : { incompleteReason: row.reason }),
    }),
  ]);

  const events = await ctx.readEvents({
    ...ctx.responsesProfile(row.credential),
    model: 'gpt-6.2-sol',
  });

  expect(events.at(-1)).toMatchObject({
    kind: 'answer',
    message: {
      content: [{ type: 'text', text: 'Checking the beds.' }, ...row.toolUses],
    },
    stop: row.stop,
    usage: { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 9 },
  });
});

test.each(
  [
    { kind: 'api_key' as const },
    { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
  ].flatMap((credential) => [
    { credential, lineName: 'LF', lineEnd: '\n' as const },
    { credential, lineName: 'CR', lineEnd: '\r' as const },
    { credential, lineName: 'CRLF', lineEnd: '\r\n' as const },
  ]),
)(
  'it answers a completed Responses refusal as refusal and drops its tool uses, on $credential.kind with $lineName',
  async (row) => {
    const ctx = setupTest([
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

    const events = await ctx.readEvents({
      ...ctx.responsesProfile(row.credential),
      model: 'gpt-6.2-sol',
    });

    expect(events.at(-1)).toMatchObject({
      kind: 'answer',
      message: { content: [{ type: 'text', text: 'I cannot answer.' }] },
      stop: 'refusal',
    });
  },
);

test('it answers Responses reasoning with the item as its signature', async () => {
  const ctx = setupTest([
    buildResponsesStream({
      items: [
        { type: 'reasoning', id: 'rs_1', summary: 'Bed 3 is the kale bed.', encrypted: 'enc-kale' },
        { type: 'message', id: 'msg_1', text: 'Kale.' },
      ],
      status: 'completed',
    }),
  ]);

  const events = await ctx.readEvents({
    ...ctx.responsesProfile({ kind: 'api_key' }),
    model: 'gpt-6.2-sol',
  });

  expect(events.at(-1)).toStrictEqual({
    kind: 'answer',
    maxTokens: expect.any(Number),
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
    usage: { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 9 },
  });
});

test.each(
  [
    { credential: { kind: 'api_key' as const } },
    {
      credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    },
  ].flatMap((route) => [
    {
      credential: route.credential,
      code: 'invalid_prompt',
      lineName: 'LF',
      lineEnd: '\n' as const,
    },
    {
      credential: route.credential,
      code: 'invalid_prompt',
      lineName: 'CR',
      lineEnd: '\r' as const,
    },
    {
      credential: route.credential,
      code: 'invalid_prompt',
      lineName: 'CRLF',
      lineEnd: '\r\n' as const,
    },
    {
      credential: route.credential,
      code: 'invalid_image',
      lineName: 'LF',
      lineEnd: '\n' as const,
    },
  ]),
)(
  'it answers a Responses stream that failed with $code as invalid_request, with the usage it reported, on $credential.kind with $lineName',
  async (row) => {
    const ctx = setupTest([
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

    const events = await ctx.readEvents({
      ...ctx.responsesProfile(row.credential),
      model: 'gpt-6.2-sol',
    });

    expect(events.at(-1)).toStrictEqual({
      kind: 'failed',
      error: 'invalid_request',
      detail: 'the model API ended its answer with a failure (invalid_request)',
      usage: { inputTokens: 30, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 4 },
    });
  },
);

test('it answers a failed response.done with usage null with no usage, on a ChatGPT plan', async () => {
  const ctx = setupTest([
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

  const events = await ctx.readEvents({
    ...ctx.responsesProfile({ kind: 'chatgpt_plan', accountID: 'acct-garden-1', planType: 'plus' }),
    model: 'gpt-6.2-sol',
  });

  expect(events.at(-1)).toStrictEqual({
    kind: 'failed',
    error: 'unknown',
    detail: expect.any(String),
  });
});

test.each([
  { name: 'free when it holds no output', output: [], free: { isFree: true as const } },
  {
    name: 'not free when it holds a part of an answer',
    output: [
      {
        type: 'message',
        id: 'msg-1',
        role: 'assistant',
        status: 'incomplete',
        content: [{ type: 'output_text', text: 'The peas', annotations: [] }],
      },
    ],
    free: {},
  },
])('it reads a rate limit in a failed response as $name', async (row) => {
  const response = {
    id: 'resp_loop_1',
    status: 'failed',
    error: { code: 'rate_limit_exceeded', message: 'slow down' },
    output: row.output,
    usage: null,
  };

  const ctx = setupTest([
    { kind: 'stream', events: [{ type: 'response.failed', response }] },
    { kind: 'stream', events: [{ type: 'response.done', response }] },
  ]);

  const profile = {
    ...ctx.responsesProfile({ kind: 'chatgpt_plan', accountID: 'acct-garden-1', planType: 'plus' }),
    model: 'gpt-6.2-sol',
  };

  const failed = await ctx.readEvents(profile);
  const done = await ctx.readEvents(profile);

  const refused = {
    kind: 'failed' as const,
    error: 'rate_limit' as const,
    detail: 'the model API ended its answer with a failure (rate_limit)',
    ...row.free,
  };

  expect([failed.at(-1), done.at(-1)]).toStrictEqual([refused, refused]);
});

test('it never calls a request free once a failure held a part of an answer, whatever comes after it', async () => {
  const error = { code: 'rate_limit_exceeded', message: 'slow down' };

  const output = [
    {
      type: 'message',
      id: 'msg-1',
      role: 'assistant',
      status: 'incomplete',
      content: [{ type: 'output_text', text: 'The peas', annotations: [] }],
    },
  ];

  const ctx = setupTest([
    {
      kind: 'stream',
      events: [
        { type: 'response.failed', response: { status: 'failed', error, output, usage: null } },
        { type: 'error', ...error },
      ],
    },
  ]);

  const events = await ctx.readEvents({
    ...ctx.responsesProfile({ kind: 'api_key' }),
    model: 'gpt-6.2-sol',
  });

  expect(events.at(-1)).not.toHaveProperty('isFree');
});

test('it answers a failed response.done with the usage it holds, on a ChatGPT plan', async () => {
  const ctx = setupTest([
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

  const events = await ctx.readEvents({
    ...ctx.responsesProfile({ kind: 'chatgpt_plan', accountID: 'acct-garden-1', planType: 'plus' }),
    model: 'gpt-6.2-sol',
  });

  expect(events.at(-1)).toStrictEqual({
    kind: 'failed',
    error: 'unknown',
    detail: expect.any(String),
    usage: { inputTokens: 30, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 4 },
  });
});

test.each([
  { kind: 'api_key' as const },
  { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
])('it answers a Responses error event by its code, on $kind', async (credential) => {
  const ctx = setupTest([
    {
      kind: 'stream',
      events: [{ type: 'error', code: 'rate_limit_exceeded', message: 'slow down' }],
    },
  ]);

  const events = await ctx.readEvents({
    ...ctx.responsesProfile(credential),
    model: 'gpt-6.2-sol',
  });

  expect(events.at(-1)).toStrictEqual({
    kind: 'failed',
    error: 'rate_limit',
    detail: 'the model API ended its answer with a failure (rate_limit)',
    isFree: true,
  });
});

test.each([
  { kind: 'api_key' as const },
  { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
])(
  'it answers a Responses stream that ends early as failed with no usage, on $kind',
  async (credential) => {
    const ctx = setupTest([
      buildResponsesStream({ items: [{ type: 'message', id: 'msg_1', text: 'Ka' }], status: null }),
    ]);

    const events = await ctx.readEvents({
      ...ctx.responsesProfile(credential),
      model: 'gpt-6.2-sol',
    });

    expect(events.at(-1)).toStrictEqual({
      kind: 'failed',
      error: 'unknown',
      detail: 'the model API ended before its answer was whole',
    });
  },
);

test.each(
  [
    { api: 'anthropic-messages' as const, credential: { kind: 'api_key' as const } },
    { api: 'anthropic-messages' as const, credential: { kind: 'claude_plan' as const } },
    { api: 'openai-responses' as const, credential: { kind: 'api_key' as const } },
    {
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
  'it answers an error body of status $status past the guest limit as $error with a fixed detail, on $api with $credential.kind',
  async (row) => {
    const ctx = setupTest([
      {
        kind: 'error',
        status: row.status,
        body: { error: { type: 'api_error', message: 'kale '.repeat(20_000) } },
      },
    ]);

    const profile =
      row.api === 'anthropic-messages'
        ? ctx.messagesProfile(row.credential)
        : { ...ctx.responsesProfile(row.credential), model: 'gpt-6.2-sol' };

    const events = await ctx.readEvents(profile);

    expect(events).toStrictEqual([
      {
        kind: 'failed',
        error: row.error,
        detail: 'the model API sent an error body past the limit',
      },
    ]);
  },
);

test.each([
  { credential: { kind: 'api_key' as const }, terminal: 'response.completed' },
  {
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    terminal: 'response.done',
  },
])(
  'it answers a refusal that only the terminal output holds as refusal and drops its tool uses, on $credential.kind',
  async (row) => {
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

    const ctx = setupTest([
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

    const events = await ctx.readEvents({
      ...ctx.responsesProfile(row.credential),
      model: 'gpt-6.2-sol',
    });

    expect(events.at(-1)).toMatchObject({
      kind: 'answer',
      stop: 'refusal',
      message: { content: [] },
    });
  },
);

test.each([
  { kind: 'api_key' as const },
  { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
])(
  'it answers a completed response that reports no usage with no usage, on $kind',
  async (credential) => {
    const ctx = setupTest([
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

    const events = await ctx.readEvents({
      ...ctx.responsesProfile(credential),
      model: 'gpt-6.2-sol',
    });

    expect(events.at(-1)).toStrictEqual({
      kind: 'answer',
      maxTokens: expect.any(Number),
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'Kale.', signature: expect.any(String) }],
        source: expect.any(Object),
      },
      stop: 'end',
    });
  },
);

test.each([
  { api: 'anthropic-messages' as const, credential: { kind: 'api_key' as const } },
  { api: 'anthropic-messages' as const, credential: { kind: 'claude_plan' as const } },
  { api: 'openai-responses' as const, credential: { kind: 'api_key' as const } },
  {
    api: 'openai-responses' as const,
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
  },
])(
  'it sends the same bytes for the same request twice, on $api with $credential.kind',
  async (row) => {
    const answer =
      row.api === 'anthropic-messages'
        ? buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' })
        : buildResponsesStream({
            items: [{ type: 'message', id: 'msg_1', text: 'Kale.' }],
            status: 'completed',
          });

    const ctx = setupTest([answer, answer]);

    const profile =
      row.api === 'anthropic-messages'
        ? ctx.messagesProfile(row.credential)
        : { ...ctx.responsesProfile(row.credential), model: 'gpt-6.2-sol' };

    await ctx.readEvents(profile);
    await ctx.readEvents(profile);

    expect(ctx.scripted.requests[0]?.body).toBe(ctx.scripted.requests[1]?.body ?? '');
  },
);

test('it sends a stored Messages answer back with its reasoning, its call and the result', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.readRequestEvents(ctx.messagesProfile({ kind: 'api_key' }), {
    cacheKey: 'thread-water',
    system: 'You help with the garden.',
    tools: [{ name: 'beds_water', description: 'Waters a bed.', inputSchema: { type: 'object' } }],
    messages: [
      { role: 'user', text: 'Water bed 3.' },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'Bed 3 needs water.', signature: 'sig-water' },
          { type: 'tool-use', id: 'toolu_9', name: 'beds_water', input: { bed: 3 } },
        ],
        source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-haiku-5-5' },
      },
      {
        role: 'result',
        toolUseID: 'toolu_9',
        name: 'beds_water',
        isError: false,
        text: 'Bed 3 is watered.',
      },
    ],
  });

  const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');

  expect(body).toMatchObject({
    messages: [
      { role: 'user' },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'Bed 3 needs water.', signature: 'sig-water' },
          { type: 'tool_use', id: 'toolu_9', name: 'beds_water', input: { bed: 3 } },
        ],
      },
      {
        role: 'user',
        content: [expect.objectContaining({ type: 'tool_result', tool_use_id: 'toolu_9' })],
      },
      { role: 'system', content: [], output_config: { effort: 'medium' } },
    ],
  });
});

test('it sends a stored Responses answer back with its reasoning item, its call and the result', async () => {
  const ctx = setupTest([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_2', text: 'Done.' }],
      status: 'completed',
    }),
  ]);

  const reasoningItem = JSON.stringify({
    type: 'reasoning',
    id: 'rs_1',
    summary: [{ type: 'summary_text', text: 'Bed 3 needs water.' }],
    encrypted_content: 'enc-water',
  });

  await ctx.readRequestEvents(
    { ...ctx.responsesProfile({ kind: 'api_key' }), model: 'gpt-6.2-sol' },
    {
      cacheKey: 'thread-water',
      system: 'You help with the garden.',
      tools: [
        { name: 'beds_water', description: 'Waters a bed.', inputSchema: { type: 'object' } },
      ],
      messages: [
        { role: 'user', text: 'Water bed 3.' },
        {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'Bed 3 needs water.', signature: reasoningItem },
            { type: 'tool-use', id: 'call_1|fc_1', name: 'beds_water', input: { bed: 3 } },
          ],
          source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
        },
        {
          role: 'result',
          toolUseID: 'call_1|fc_1',
          name: 'beds_water',
          isError: false,
          text: 'Bed 3 is watered.',
        },
      ],
    },
  );

  const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');

  expect(body).toMatchObject({
    input: expect.arrayContaining([
      expect.objectContaining({ type: 'reasoning', id: 'rs_1', encrypted_content: 'enc-water' }),
      expect.objectContaining({ type: 'function_call', call_id: 'call_1', name: 'beds_water' }),
      expect.objectContaining({ type: 'function_call_output', call_id: 'call_1' }),
    ]),
  });
});

test.each([
  { api: 'anthropic-messages' as const, credential: { kind: 'api_key' as const } },
  { api: 'anthropic-messages' as const, credential: { kind: 'claude_plan' as const } },
  { api: 'openai-responses' as const, credential: { kind: 'api_key' as const } },
  {
    api: 'openai-responses' as const,
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
  },
])(
  'it ends a request aborted before any event as failed with no usage, on $api with $credential.kind',
  async (row) => {
    const ctx = setupTest([{ kind: 'stream', events: [], isHeldOpen: true }]);

    const profile =
      row.api === 'anthropic-messages'
        ? ctx.messagesProfile(row.credential)
        : { ...ctx.responsesProfile(row.credential), model: 'gpt-6.2-sol' };

    const reading = ctx.readEvents(profile);

    await waitFor(() => {
      expect(ctx.scripted.requests).toHaveLength(1);
    });

    ctx.abort.abort();

    const events = await reading;

    expect(events).toStrictEqual([
      { kind: 'failed', error: 'unknown', detail: 'the request was stopped' },
    ]);
  },
);

test('it sends the call and the result of a Responses answer to a Messages model, without its reasoning', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.readRequestEvents(ctx.messagesProfile({ kind: 'api_key' }), {
    cacheKey: 'thread-water',
    system: 'You help with the garden.',
    tools: [{ name: 'beds_water', description: 'Waters a bed.', inputSchema: { type: 'object' } }],
    messages: [
      { role: 'user', text: 'Water bed 3.' },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'Bed 3 needs water.', signature: '{"id":"rs_1"}' },
          { type: 'tool-use', id: 'call_1|fc_1', name: 'beds_water', input: { bed: 3 } },
        ],
        source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
      },
      {
        role: 'result',
        toolUseID: 'call_1|fc_1',
        name: 'beds_water',
        isError: false,
        text: 'Bed 3 is watered.',
      },
    ],
  });

  const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');

  expect(body).toMatchObject({
    messages: [
      { role: 'user' },
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'call_1_fc_1', name: 'beds_water', input: { bed: 3 } }],
      },
      {
        role: 'user',
        content: [expect.objectContaining({ type: 'tool_result', tool_use_id: 'call_1_fc_1' })],
      },
      { role: 'system' },
    ],
  });
});

test('it sends the call and the result of a Messages answer to a Responses model, without its reasoning', async () => {
  const ctx = setupTest([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_2', text: 'Done.' }],
      status: 'completed',
    }),
  ]);

  await ctx.readRequestEvents(
    { ...ctx.responsesProfile({ kind: 'api_key' }), model: 'gpt-6.2-sol' },
    {
      cacheKey: 'thread-water',
      system: 'You help with the garden.',
      tools: [
        { name: 'beds_water', description: 'Waters a bed.', inputSchema: { type: 'object' } },
      ],
      messages: [
        { role: 'user', text: 'Water bed 3.' },
        {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'Bed 3 needs water.', signature: 'sig-water' },
            { type: 'tool-use', id: 'toolu_9', name: 'beds_water', input: { bed: 3 } },
          ],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-haiku-5-5' },
        },
        {
          role: 'result',
          toolUseID: 'toolu_9',
          name: 'beds_water',
          isError: false,
          text: 'Bed 3 is watered.',
        },
      ],
    },
  );

  const sent = ctx.scripted.requests[0]?.body ?? '{}';
  const body: unknown = JSON.parse(sent);

  expect({ body, hasReasoning: sent.includes('needs water') }).toMatchObject({
    body: {
      input: expect.arrayContaining([
        expect.objectContaining({ type: 'function_call', call_id: 'toolu_9', name: 'beds_water' }),
        expect.objectContaining({ type: 'function_call_output', call_id: 'toolu_9' }),
      ]),
    },
    hasReasoning: false,
  });
});

test('it sends every tool of a Messages request as loaded, before the package placeholder', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.readRequestEvents(ctx.messagesProfile({ kind: 'api_key' }), {
    cacheKey: 'thread-beds',
    system: 'You help with the garden.',
    tools: [
      {
        name: 'beds_list',
        description: 'Lists the beds in a row.',
        inputSchema: { type: 'object', properties: { row: { type: 'integer' } } },
      },
      {
        name: 'beds_water',
        description: 'Waters a bed.',
        inputSchema: { type: 'object', properties: { bed: { type: 'integer' } } },
      },
    ],
    messages: [{ role: 'user', text: 'Which beds need water?' }],
  });

  const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');

  expect(body).toMatchObject({
    tools: [
      { name: 'beds_list' },
      { name: 'beds_water' },
      { name: '__pi_deferred_placeholder__', defer_loading: true },
    ],
  });
});

test('it answers a Claude plan call by the name of the tool the request gave, whatever its case', async () => {
  const ctx = setupTest([
    buildMessagesStream({
      blocks: [{ type: 'tool_use', id: 'toolu_1', name: 'Read', input: { bed: 3 } }],
      stopReason: 'tool_use',
    }),
  ]);

  const events = await ctx.readRequestEvents(ctx.messagesProfile({ kind: 'claude_plan' }), {
    cacheKey: 'thread-log',
    system: 'You tend the garden log.',
    tools: [{ name: 'read', description: 'Reads a bed log.', inputSchema: { type: 'object' } }],
    messages: [{ role: 'user', text: 'Read the log of bed 3.' }],
  });

  expect(events.at(-1)).toMatchObject({
    kind: 'answer',
    message: { content: [{ type: 'tool-use', id: 'toolu_1', name: 'read', input: { bed: 3 } }] },
    stop: 'tool_uses',
  });
});

test('it sends the system prompt after the package block that a Claude plan request starts with', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.readEvents(ctx.messagesProfile({ kind: 'claude_plan' }));

  const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');

  expect(body).toMatchObject({
    system: [{ text: expect.any(String) }, { text: 'You help with the garden.' }],
  });
});

test('it sends an OpenAI key request with the bearer stand-in, store false, the cache key and no service tier', async () => {
  const ctx = setupTest([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Kale.' }],
      status: 'completed',
    }),
  ]);

  await ctx.readEvents({ ...ctx.responsesProfile({ kind: 'api_key' }), model: 'gpt-6.2-sol' });

  const [request] = ctx.scripted.requests;
  const body: unknown = JSON.parse(request?.body ?? '{}');

  expect({
    url: request?.url,
    authorization: request?.headers['authorization'],
    body,
    hasServiceTier: isRecord(body) && Object.hasOwn(body, 'service_tier'),
  }).toMatchObject({
    url: 'https://model.test/v1/responses',
    authorization: `Bearer ${CREDENTIAL_STAND_IN}`,
    body: { store: false, prompt_cache_key: 'thread-garden' },
    hasServiceTier: false,
  });
});

test.each([
  {
    title: 'a refused key',
    status: 401,
    body: { error: { type: 'authentication_error', message: 'invalid x-api-key: fern-key-1234' } },
    detail: 'the model API answered 401 (auth)',
  },
  {
    title: 'one model that the key may not use',
    status: 403,
    body: { error: { type: 'permission_error', message: 'fern-key-1234 may not use it' } },
    detail: 'the model API answered 403 (model_not_found)',
  },
  {
    title: 'a spending limit that a model gateway reached',
    status: 403,
    body: {
      type: 'error',
      error: { type: 'limit_reached', counter: 'provider_day', message: 'no more today' },
    },
    detail: 'the model API answered 403 (quota)',
  },
])('it names the status and the kind of $title, and repeats none of the reply', async (row) => {
  const ctx = setupTest([{ kind: 'error', status: row.status, body: row.body }]);

  const events = await ctx.readEvents(ctx.messagesProfile({ kind: 'api_key' }));

  expect(events).toMatchObject([{ kind: 'failed', detail: row.detail }]);
});

test('it says when the API takes another request', async () => {
  const ctx = setupTest([
    {
      kind: 'error',
      status: 429,
      body: { error: { type: 'rate_limit_error', message: 'slow down' } },
      headers: { 'retry-after': '90' },
    },
  ]);

  const sentAtMs = Date.now();

  const events = await ctx.readEvents(ctx.messagesProfile({ kind: 'api_key' }));

  expect(events).toStrictEqual([
    {
      kind: 'failed',
      error: 'rate_limit',
      detail: 'the model API answered 429 (rate_limit)',
      retryAtMs: expect.toBeWithin(sentAtMs + 90_000, Date.now() + 90_001),
    },
  ]);
});

test('it says why no answer came', async () => {
  const ctx = setupTest([]);
  const events: ModelEvent[] = [];

  for await (const event of streamModelAnswer(
    ctx.messagesProfile({ kind: 'api_key' }),
    { cacheKey: 'thread-garden', system: '', tools: [], messages: [{ role: 'user', text: 'Hi' }] },
    () => Promise.reject(new Error('the greenhouse line is down')),
    ctx.abort.signal,
  )) {
    events.push(event);
  }

  expect(events).toStrictEqual([
    {
      kind: 'failed',
      error: 'unknown',
      detail: 'no answer came from the model API: the greenhouse line is down',
    },
  ]);
});

test('it reports the 1-hour cache writes of a mixed answer apart', async () => {
  const ctx = setupTest([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Peas.' }],
      stopReason: 'end_turn',
      usage: { input: 40, output: 9, cacheRead: 0, cacheWrite5m: 300, cacheWrite1h: 700 },
    }),
  ]);

  const events = await ctx.readEvents(ctx.messagesProfile({ kind: 'api_key' }));

  expect(events.at(-1)).toMatchObject({
    usage: {
      inputTokens: 40,
      cacheReadTokens: 0,
      cacheWriteTokens: 1000,
      cacheWriteHourTokens: 700,
      outputTokens: 9,
    },
  });
});

test('it takes every cache write of a request that keeps its cache for an hour as an hour write, when the API does not split them', async () => {
  const ctx = setupTest([
    {
      kind: 'stream',
      events: [
        {
          type: 'response.failed',
          response: {
            status: 'failed',
            error: { code: 'server_error', message: 'down' },
            usage: {
              input_tokens: 530,
              output_tokens: 4,
              input_tokens_details: { cache_write_tokens: 500 },
            },
          },
        },
      ],
    },
  ]);

  const events = await ctx.readEvents({
    ...ctx.responsesProfile({ kind: 'api_key' }),
    cacheLifetime: 'long',
  });

  expect(events.at(-1)).toMatchObject({
    usage: { inputTokens: 30, cacheWriteTokens: 500, cacheWriteHourTokens: 500 },
  });
});

test('it sends an OpenRouter request to the Messages API with the key in a bearer header and the named upstream', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  const events = await ctx.readEvents({
    ...ctx.messagesProfile({ kind: 'openrouter_key', upstream: 'greenhouse/fp8' }),
    model: 'openai/gpt-4o-mini',
    baseURL: 'https://model.test/api',
  });

  const [request] = ctx.scripted.requests;
  const body: unknown = JSON.parse(request?.body ?? '{}');

  expect({
    url: request?.url,
    authorization: request?.headers['authorization'],
    key: request?.headers['x-api-key'],
    provider: isRecord(body) ? body['provider'] : null,
    last: events.at(-1)?.kind,
  }).toStrictEqual({
    url: expect.stringContaining('https://model.test/api/v1/messages'),
    authorization: `Bearer ${CREDENTIAL_STAND_IN}`,
    key: undefined,
    provider: { order: ['greenhouse/fp8'], allow_fallbacks: false },
    last: 'answer',
  });
});

test.each(['anthropic-messages', 'openai-responses'] as const)(
  'it asks a model at home that no list holds, over %s',
  async (api) => {
    const ctx = setupTest([
      api === 'anthropic-messages'
        ? buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' })
        : buildResponsesStream({
            items: [{ type: 'message', id: 'msg_1', text: 'Peas.' }],
            status: 'completed',
          }),
    ]);

    const events = await ctx.readEvents({
      ...ctx.messagesProfile({ kind: 'api_key' }),
      api,
      model: 'orchard-large',
      unlisted: { contextWindow: 50_000 },
    });

    expect(events.at(-1)).toMatchObject({
      kind: 'answer',
      message: { content: [{ type: 'text', text: 'Peas.' }], source: { model: 'orchard-large' } },
    });
  },
);

test.each([
  { title: 'an API key', credential: { kind: 'api_key' as const }, model: 'claude-haiku-5-5' },
  {
    title: 'a Claude plan',
    credential: { kind: 'claude_plan' as const },
    model: 'claude-haiku-5-5',
  },
  {
    title: 'an OpenRouter key',
    credential: { kind: 'openrouter_key' as const },
    model: 'openai/gpt-4o-mini',
  },
  {
    title: 'a model at home',
    credential: { kind: 'api_key' as const },
    model: 'orchard-large',
    unlisted: { contextWindow: 50_000 },
  },
])(
  'it puts each picture right after its marker in a Messages request, with $title',
  async (row) => {
    const ctx = setupTest([
      buildMessagesStream({
        blocks: [{ type: 'text', text: 'The first.' }],
        stopReason: 'end_turn',
      }),
    ]);

    const { title: _, ...route } = row;

    await ctx.readRequestEvents({ ...ctx.messagesProfile(row.credential), ...route }, ctx.pictured);

    const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');
    const messages = isRecord(body) && Array.isArray(body['messages']) ? body['messages'] : [];

    // The package may add a message of its own at the end.
    expect({ messages: messages.slice(0, 3) }).toMatchObject({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Which is a fern?\n<dropped-image n="1"/>' },
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/png',
                data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
              },
            },
            { type: 'text', text: '\n<dropped-image n="2"/>' },
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'Qg==' } },
            { type: 'text', text: '\nTell me.' },
          ],
        },
        { role: 'assistant' },
        {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              content: [
                { type: 'text', text: 'Here it is.' },
                {
                  type: 'image',
                  source: { type: 'base64', media_type: 'image/webp', data: 'Qw==' },
                },
              ],
            },
          ],
        },
      ],
    });
  },
);

test.each([
  { title: 'an API key', credential: { kind: 'api_key' as const }, model: 'gpt-5.5' },
  {
    title: 'a ChatGPT plan',
    credential: { kind: 'chatgpt_plan' as const, accountID: 'acct-garden-1', planType: 'plus' },
    model: 'gpt-6.2-sol',
  },
  {
    title: 'a model at home',
    credential: { kind: 'api_key' as const },
    model: 'orchard-large',
    unlisted: { contextWindow: 50_000 },
  },
])(
  'it puts each picture right after its marker in a Responses request, with $title',
  async (row) => {
    const ctx = setupTest([
      buildResponsesStream({
        items: [{ type: 'message', id: 'msg_1', text: 'The first.' }],
        status: 'completed',
      }),
    ]);

    const { title: _, ...route } = row;

    await ctx.readRequestEvents(
      { ...ctx.responsesProfile(row.credential), ...route },
      ctx.pictured,
    );

    const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');

    expect(body).toMatchObject({
      input: expect.arrayContaining([
        expect.objectContaining({
          role: 'user',
          content: [
            { type: 'input_text', text: 'Which is a fern?\n<dropped-image n="1"/>' },
            {
              type: 'input_image',
              detail: 'auto',
              image_url:
                'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
            },
            { type: 'input_text', text: '\n<dropped-image n="2"/>' },
            { type: 'input_image', detail: 'auto', image_url: 'data:image/jpeg;base64,Qg==' },
            { type: 'input_text', text: '\nTell me.' },
          ],
        }),
        expect.objectContaining({
          type: 'function_call_output',
          output: [
            { type: 'input_text', text: 'Here it is.' },
            { type: 'input_image', detail: 'auto', image_url: 'data:image/webp;base64,Qw==' },
          ],
        }),
      ]),
    });
  },
);

test('it sends a new Claude that you typed in its effort, up to the highest', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.readEvents({
    ...ctx.messagesProfile({ kind: 'api_key' }),
    model: 'claude-thistle-9',
    effort: 'max',
    unlisted: { contextWindow: 256_000 },
  });

  const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');

  expect(body).toMatchObject({
    thinking: { type: 'adaptive' },
    output_config: { effort: 'max' },
  });
});

test('it sends a new OpenAI model that you typed in the highest effort that you picked', async () => {
  const ctx = setupTest([
    buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Peas.' }],
      status: 'completed',
    }),
  ]);

  await ctx.readEvents({
    ...ctx.responsesProfile({ kind: 'api_key' }),
    model: 'orchard-large',
    effort: 'max',
    unlisted: { contextWindow: 256_000 },
  });

  const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');

  expect(body).toMatchObject({ reasoning: { effort: 'max' } });
});
