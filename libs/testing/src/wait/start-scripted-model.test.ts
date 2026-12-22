import { expect, onTestFinished, test } from 'bun:test';
import { startScriptedModel } from './start-scripted-model';
import { waitForCondition } from './wait-for-condition';

function setupTest() {
  const model = startScriptedModel();

  onTestFinished(() => model.stop());

  return { model };
}

test('it answers each request with the next scripted reply', async () => {
  const ctx = setupTest();

  ctx.model.addReplies(
    { toolUse: { name: 'mcp__nixie__note_read', input: { name: 'a' } } },
    { text: 'done' },
  );

  const sendRequest = async () => {
    const response = await fetch(`${ctx.model.url}/v1/messages`, {
      method: 'POST',
      body: JSON.stringify({ model: 'model-a', messages: [] }),
    });

    return response.json();
  };

  const first = await sendRequest();
  const second = await sendRequest();

  expect(first).toMatchObject({
    model: 'model-a',
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', name: 'mcp__nixie__note_read', input: { name: 'a' } }],
  });

  expect(second).toMatchObject({
    model: 'model-a',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: 'done' }],
  });
});

test('it reports the input tokens a scripted reply sets, and 10 for one that sets none', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({ text: 'large', inputTokens: 150_000 }, { text: 'small' });

  const sendRequest = async () => {
    const response = await fetch(`${ctx.model.url}/v1/messages`, {
      method: 'POST',
      body: JSON.stringify({ model: 'model-a', messages: [] }),
    });

    return response.json();
  };

  const first = await sendRequest();
  const second = await sendRequest();

  expect(first).toMatchObject({ usage: { input_tokens: 150_000 } });
  expect(second).toMatchObject({ usage: { input_tokens: 10 } });
});

test('it streams the input tokens a scripted reply sets in its message start', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({ text: 'large', inputTokens: 150_000 });

  const response = await fetch(`${ctx.model.url}/v1/messages`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-a', stream: true, messages: [] }),
  });

  const text = await response.text();

  expect(text).toInclude('"usage":{"input_tokens":150000,"output_tokens":1}');
});

test('it reports the whole usage a scripted reply sets, cache writes included', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({
    text: 'cached',
    usage: {
      input_tokens: 40,
      output_tokens: 12,
      cache_creation_input_tokens: 3000,
      cache_read_input_tokens: 800,
      cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 2000 },
    },
  });

  const response = await fetch(`${ctx.model.url}/v1/messages`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-a', messages: [] }),
  });

  const body: unknown = await response.json();

  expect(body).toMatchObject({
    usage: {
      input_tokens: 40,
      output_tokens: 12,
      cache_creation_input_tokens: 3000,
      cache_read_input_tokens: 800,
      cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 2000 },
    },
  });
});

test('it streams a scripted usage with the input side in its message start and the output in its last delta', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({
    text: 'cached',
    usage: {
      input_tokens: 40,
      output_tokens: 12,
      cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 2000 },
    },
  });

  const response = await fetch(`${ctx.model.url}/v1/messages`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-a', stream: true, messages: [] }),
  });

  const text = await response.text();

  expect(text).toInclude(
    '"usage":{"input_tokens":40,"output_tokens":1,"cache_creation":{"ephemeral_5m_input_tokens":0,"ephemeral_1h_input_tokens":2000}}',
  );

  expect(text).toInclude('"usage":{"output_tokens":12}');
});

test('it streams a reply as server-sent events when the request asks', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({ text: 'streamed' });

  const response = await fetch(`${ctx.model.url}/v1/messages`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-a', stream: true, messages: [] }),
  });

  const text = await response.text();

  expect(response.headers.get('content-type')).toBe('text/event-stream');
  expect(text).toInclude('"text_delta","text":"streamed"');
  expect(text).toEndWith('event: message_stop\ndata: {"type":"message_stop"}\n\n');
});

test('it answers the Responses endpoint with the reply text and its Responses usage', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({
    text: 'answered',
    responsesUsage: {
      input_tokens: 900,
      output_tokens: 40,
      input_tokens_details: { cached_tokens: 600 },
    },
  });

  const response = await fetch(`${ctx.model.url}/v1/responses`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-o', input: 'Hi.' }),
  });

  const reply: unknown = await response.json();

  expect(reply).toStrictEqual({
    id: expect.toStartWith('resp_'),
    object: 'response',
    model: 'model-o',
    status: 'completed',
    output: [
      {
        type: 'message',
        id: expect.toStartWith('msg_'),
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: 'answered', annotations: [] }],
      },
    ],
    usage: {
      input_tokens: 900,
      output_tokens: 40,
      total_tokens: 940,
      input_tokens_details: { cached_tokens: 600 },
      output_tokens_details: { reasoning_tokens: 0 },
    },
  });
});

test('it streams a Responses reply that ends with its usage in the completed event', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({ text: 'streamed' });

  const response = await fetch(`${ctx.model.url}/v1/responses`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-o', stream: true, input: 'Hi.' }),
  });

  const text = await response.text();

  const last = text.trim().split('\n').at(-1) ?? '';

  expect(JSON.parse(last.slice('data: '.length))).toStrictEqual({
    type: 'response.completed',
    response: expect.objectContaining({
      status: 'completed',
      usage: {
        input_tokens: 10,
        output_tokens: 5,
        total_tokens: 15,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens_details: { reasoning_tokens: 0 },
      },
    }),
  });
});

test('it streams a Responses reply with the start and end events of its output item', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({ text: 'streamed' });

  const response = await fetch(`${ctx.model.url}/v1/responses`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-o', stream: true, input: 'Hi.' }),
  });

  const body = await response.text();

  const events = body
    .trim()
    .split('\n\n')
    .map((block) => block.split('\n')[0]);

  expect(events).toStrictEqual([
    'event: response.created',
    'event: response.output_item.added',
    'event: response.output_text.delta',
    'event: response.output_item.done',
    'event: response.completed',
  ]);
});

test('it refuses a request past the end of its script with a 400', async () => {
  const ctx = setupTest();

  const response = await fetch(`${ctx.model.url}/v1/messages`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-a', messages: [] }),
  });

  expect(response.status).toBe(400);
});

test('it answers a scripted refusal with a 400 that carries the API error message', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({ refusal: 'prompt is too long: 210000 tokens > 200000 maximum' });

  const response = await fetch(`${ctx.model.url}/v1/messages`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-a', messages: [] }),
  });

  const body: unknown = await response.json();

  expect(response.status).toBe(400);

  expect(body).toStrictEqual({
    type: 'error',
    error: {
      type: 'invalid_request_error',
      message: 'prompt is too long: 210000 tokens > 200000 maximum',
    },
  });
});

test('it answers a scripted credential failure with a 401 the CLI does not retry', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({ authFailure: 'invalid x-api-key' });

  const response = await fetch(`${ctx.model.url}/v1/messages`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-a', messages: [] }),
  });

  const body: unknown = await response.json();

  expect(response.status).toBe(401);
  expect(response.headers.get('x-should-retry')).toBe('false');

  expect(body).toStrictEqual({
    type: 'error',
    error: { type: 'authentication_error', message: 'invalid x-api-key' },
  });
});

test('it records every request with its path, headers and body', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({ text: 'ok' });

  await fetch(`${ctx.model.url}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': 'placeholder' },
    body: JSON.stringify({ model: 'model-a', messages: [{ role: 'user', content: 'hi' }] }),
  });

  expect(ctx.model.requests).toMatchObject([
    {
      path: '/v1/messages',
      headers: { 'x-api-key': 'placeholder' },
      body: { model: 'model-a', messages: [{ role: 'user', content: 'hi' }] },
    },
  ]);
});

test('it holds a gated reply until its gate resolves', async () => {
  const ctx = setupTest();
  const gate = Promise.withResolvers<void>();

  ctx.model.addReplies({ text: 'held', gate: gate.promise });

  const response = fetch(`${ctx.model.url}/v1/messages`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-a', messages: [] }),
  });

  await waitForCondition(() => ctx.model.requests.length === 1);

  const statusBeforeGate = Bun.peek.status(response);

  gate.resolve();

  const answered = await response;

  expect(statusBeforeGate).toBe('pending');

  await expect(answered.json()).resolves.toMatchObject({
    content: [{ type: 'text', text: 'held' }],
  });
});

test('it answers a request with the first reply whose condition its body meets', async () => {
  const ctx = setupTest();

  ctx.model.addReplies(
    {
      text: 'for the helper',
      when: (body) => body.tools?.some((tool) => tool.name === 'helper') === true,
    },
    { text: 'for anyone' },
  );

  const sendRequest = async (tools: readonly { name: string }[]) => {
    const response = await fetch(`${ctx.model.url}/v1/messages`, {
      method: 'POST',
      body: JSON.stringify({ model: 'model-a', messages: [], tools }),
    });

    return response.json();
  };

  const plain = await sendRequest([{ name: 'other' }]);
  const helper = await sendRequest([{ name: 'helper' }]);

  expect(plain).toMatchObject({ content: [{ type: 'text', text: 'for anyone' }] });
  expect(helper).toMatchObject({ content: [{ type: 'text', text: 'for the helper' }] });
});

test('it builds a tool call input from the request the reply answers, streamed or whole', async () => {
  const ctx = setupTest();

  ctx.model.addReplies(
    {
      toolUse: {
        name: 'mcp__nixie__note_read',
        input: (body) => ({ name: `after-${String(body.messages?.length)}-messages` }),
      },
    },
    {
      toolUse: {
        name: 'mcp__nixie__note_read',
        input: (body) => ({ name: `after-${String(body.messages?.length)}-messages` }),
      },
    },
  );

  const sendRequest = async (stream: boolean) => {
    const response = await fetch(`${ctx.model.url}/v1/messages`, {
      method: 'POST',
      body: JSON.stringify({
        model: 'model-a',
        stream,
        messages: [
          { role: 'user', content: 'a' },
          { role: 'assistant', content: 'b' },
          { role: 'user', content: 'c' },
        ],
      }),
    });

    return response.text();
  };

  const whole = await sendRequest(false);
  const streamed = await sendRequest(true);

  expect(whole).toInclude('"input":{"name":"after-3-messages"}');
  expect(streamed).toInclude(String.raw`{\"name\":\"after-3-messages\"}`);
});

test('it answers the Responses endpoint with a function call in the tool namespace', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({
    toolUse: { name: 'ping', namespace: 'mcp__nixie', input: { who: 'a' } },
  });

  const response = await fetch(`${ctx.model.url}/v1/responses`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-o', input: 'Hi.' }),
  });

  const reply: unknown = await response.json();

  expect(reply).toStrictEqual(
    expect.objectContaining({
      output: [
        {
          type: 'function_call',
          id: expect.toStartWith('fc_'),
          call_id: expect.toStartWith('call_'),
          name: 'ping',
          namespace: 'mcp__nixie',
          arguments: '{"who":"a"}',
          status: 'completed',
        },
      ],
    }),
  );
});

test('it streams a Responses function call with the events of its output item', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({ toolUse: { name: 'ping', input: {} } });

  const response = await fetch(`${ctx.model.url}/v1/responses`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-o', stream: true, input: 'Hi.' }),
  });

  const body = await response.text();

  const events = body
    .trim()
    .split('\n\n')
    .map((block) => block.split('\n')[0]);

  expect(events).toStrictEqual([
    'event: response.created',
    'event: response.output_item.added',
    'event: response.output_item.done',
    'event: response.completed',
  ]);
});

test('it answers the Responses endpoint with the status and error shape of a scripted failure', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({ failure: { status: 503, message: 'overloaded' } });

  const response = await fetch(`${ctx.model.url}/v1/responses`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-o', input: 'Hi.' }),
  });

  const body: unknown = await response.json();

  expect(response.status).toBe(503);

  expect(body).toStrictEqual({
    error: { type: 'invalid_request_error', code: null, message: 'overloaded' },
  });
});

test('it answers the messages endpoint with the status of a scripted failure', async () => {
  const ctx = setupTest();

  ctx.model.addReplies({ failure: { status: 500, message: 'broken' } });

  const response = await fetch(`${ctx.model.url}/v1/messages`, {
    method: 'POST',
    body: JSON.stringify({ model: 'model-a', messages: [] }),
  });

  const body: unknown = await response.json();

  expect(response.status).toBe(500);

  expect(body).toStrictEqual({
    type: 'error',
    error: { type: 'api_error', message: 'broken' },
  });
});

test('it answers with the text and then the tool call of one message, streamed or whole', async () => {
  const ctx = setupTest();

  ctx.model.addReplies(
    { text: 'Let me look.', toolUse: { name: 'ping', input: { who: 'a' } } },
    { text: 'Let me look.', toolUse: { name: 'ping', input: { who: 'a' } } },
  );

  const send = (stream: boolean) =>
    fetch(`${ctx.model.url}/v1/messages`, {
      method: 'POST',
      body: JSON.stringify({ model: 'model-a', messages: [], stream }),
    });

  const wholeResponse = await send(false);
  const streamedResponse = await send(true);
  const whole = await wholeResponse.json();
  const streamed = await streamedResponse.text();

  expect(whole).toMatchObject({
    stop_reason: 'tool_use',
    content: [
      { type: 'text', text: 'Let me look.' },
      { type: 'tool_use', name: 'ping', input: { who: 'a' } },
    ],
  });

  expect(streamed).toInclude('"text":"Let me look."');
  expect(streamed).toInclude('"index":1,"content_block":{"type":"tool_use"');
});

test('it searches for a deferred tool before it calls it, and calls it in the next request once a search result loads it, when it searches first', async () => {
  const model = startScriptedModel({ isSearchFirst: true });

  onTestFinished(() => model.stop());

  model.addReplies({ toolUse: { name: 'mcp__nixie__seed_order', input: { bed: 'north' } } });

  const tools = [{ name: 'mcp__nixie__seed_order', defer_loading: true }];

  const sendRequest = async (messages: readonly unknown[]) => {
    const response = await fetch(`${model.url}/v1/messages`, {
      method: 'POST',
      body: JSON.stringify({ model: 'model-a', tools, messages }),
    });

    return response.json();
  };

  const search = await sendRequest([]);

  const call = await sendRequest([
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'toolu_1',
          content: [{ type: 'tool_reference', tool_name: 'mcp__nixie__seed_order' }],
        },
      ],
    },
  ]);

  expect([search, call]).toMatchObject([
    {
      content: [
        { type: 'tool_use', name: 'mcp__nixie__tool_search', input: { query: 'seed order' } },
      ],
    },
    { content: [{ type: 'tool_use', name: 'mcp__nixie__seed_order', input: { bed: 'north' } }] },
  ]);
});
