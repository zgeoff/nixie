import { expect, test } from 'bun:test';
import { CREDENTIAL_STAND_IN } from '../constants.ts';
import { buildMessagesStream } from '../test-utils/build-messages-stream.ts';
import { buildResponsesStream } from '../test-utils/build-responses-stream.ts';
import { buildScriptedFetch } from '../test-utils/build-scripted-fetch.ts';
import type { ScriptedAnswer } from '../test-utils/build-scripted-fetch.ts';
import type {
  ProviderCredential,
  ProviderEvent,
  ProviderProfile,
  ProviderRequest,
} from '../types.ts';
import { streamModelAnswer } from './stream-model-answer.ts';

function setupTest(answers: readonly ScriptedAnswer[]) {
  const scripted = buildScriptedFetch(answers);

  const abort = new AbortController();

  const request: ProviderRequest = {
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
    model: 'gpt-5',
    baseURL: `${baseURL}/v1`,
    credential,
    effort: 'medium',
    cacheLifetime: 'short',
  });

  const readEvents = async (profile: ProviderProfile): Promise<ProviderEvent[]> => {
    const events: ProviderEvent[] = [];

    for await (const event of streamModelAnswer(profile, request, scripted.send, abort.signal)) {
      events.push(event);
    }

    return events;
  };

  return { scripted, abort, messagesProfile, responsesProfile, readEvents };
}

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

test('it returns a call with its JSON input when the model stops for tools', async () => {
  const ctx = setupTest([
    buildMessagesStream({
      blocks: [
        { type: 'tool_use', id: 'toolu_1', name: 'notes_write', input: { text: 'sow peas' } },
      ],
      stopReason: 'tool_use',
    }),
  ]);

  const events = await ctx.readEvents(ctx.messagesProfile({ kind: 'api_key' }));

  expect(events.at(-1)).toMatchObject({
    kind: 'answer',
    stop: 'calls',
    message: {
      content: [{ type: 'call', id: 'toolu_1', name: 'notes_write', input: { text: 'sow peas' } }],
    },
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

test('it ends a stream the caller aborts with a failure', async () => {
  const ctx = setupTest([
    {
      ...buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas' }], stopReason: null }),
      isHeldOpen: true,
    },
  ]);

  const events: ProviderEvent[] = [];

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

  expect(events.at(-1)).toMatchObject({ kind: 'failed', detail: 'the request was stopped' });
});

test("it sends the profile's maxTokens as the answer's output limit", async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.readEvents({ ...ctx.messagesProfile({ kind: 'api_key' }), maxTokens: 256 });

  const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');

  expect(body).toMatchObject({ max_tokens: 256 });
});
