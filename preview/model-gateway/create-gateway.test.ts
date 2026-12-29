import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPreviewModelCheck } from '../../apps/nixie/src/image/run-preview-model-check.ts';
import { createTestStack } from '../../apps/nixie/src/test-utils/create-test-stack.ts';
import { startModelAPI } from '../../verify/src/verify/harness/start-model-api.ts';
import { createGateway } from './create-gateway.ts';
import { parseConfig } from './parse-config.ts';

function setupTest(at: string) {
  const stack = createTestStack();
  const settings = readFileSync(join(import.meta.dir, 'config.yaml'), 'utf8');
  const config = parseConfig(settings);
  const directory = mkdtempSync(join(tmpdir(), 'gateway-'));

  stack.defer(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const store = join(directory, 'count.json');
  let now = Date.parse(at);
  const lines: string[] = [];

  const writeLine = (line: string) => {
    lines.push(line);
  };

  const calls: string[] = [];

  let reply: (init: BunFetchRequestInit) => Response = () => {
    throw new Error(`Unexpected upstream request number ${calls.length}`);
  };

  const send = (url: string, init: BunFetchRequestInit) => {
    calls.push(url);

    return Promise.resolve().then(() => reply(init));
  };

  const open = () => {
    const gateway = createGateway({ ...config, store }, send, () => now, writeLine);

    stack.defer(gateway.stop);

    return gateway;
  };

  const gateway = open();

  const post = (
    data: string,
    target = '/preview/v1/messages',
    extra: Record<string, string> = {},
  ) =>
    gateway.answer(
      new Request(`http://localhost${target}`, { method: 'POST', body: data, headers: extra }),
    );

  const read = (): unknown => JSON.parse(readFileSync(store, 'utf8'));

  const clearLost = () => {
    writeFileSync(
      store,
      JSON.stringify(read(), (key, value: unknown) => (key === 'lost' ? undefined : value)),
    );
  };

  return {
    stack,
    config,
    lines,
    writeLine,
    store,
    calls,
    open,
    gateway,
    post,
    read,
    clearLost,
    setTime: (time: string) => {
      now = Date.parse(time);
    },
    setReply: (next: typeof reply) => {
      reply = next;
    },
  };
}

test('it answers the preview model check on the Compose route without forwarding a model call', async () => {
  const ctx = setupTest('2026-03-30');

  const env = {
    PREVIEW_MODEL_URL: 'http://127.0.0.1:8082/preview',
    PREVIEW_MODEL: ctx.config.model,
  };

  const compose: unknown = Bun.YAML.parse(
    readFileSync(join(import.meta.dir, '..', 'compose.yaml'), 'utf8'),
  );

  await runPreviewModelCheck(env, (url, init) => ctx.gateway.answer(new Request(url, init)));

  expect(compose).toMatchObject({ services: { nixie: { environment: env } } });
  expect(ctx.calls).toStrictEqual([]);
});

test('it streams a preview reply through verify and saves the reported spend for both periods', async () => {
  const ctx = setupTest('2026-03-30');
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: ctx.gateway.answer });

  ctx.stack.defer(() => server.stop(true));

  const refused: string[] = [];

  const model = startModelAPI({
    model: 'real',
    realURL: new URL('/preview', server.url).href,
    onRefused: (reason) => {
      refused.push(reason);
    },
  });

  ctx.stack.defer(model.stop);

  const body = {
    model: ctx.config.model,
    max_tokens: 32,
    stream: true,
    messages: [{ role: 'user', content: 'Which fruit is ripe?' }],
  };

  const first = 'data: {"type":"message_start","message":{"usage":{"input_tokens":100}}}\n\n';

  const rest =
    'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Plums."}}\n\n' +
    'data: {"type":"message_delta","usage":{"output_tokens":4}}\n\n' +
    'data: {"type":"message_stop"}\n\n';

  const finish = Promise.withResolvers<void>();
  const forwarded: Request[] = [];

  ctx.stack.defer(finish.resolve);

  ctx.setReply((init) => {
    forwarded.push(new Request('http://localhost/v1/messages', init));

    return new Response(
      new ReadableStream({
        async start(controller) {
          controller.enqueue(new TextEncoder().encode(first));

          await finish.promise;

          controller.enqueue(new TextEncoder().encode(rest));
          controller.close();
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    );
  });

  const response = await fetch(`${model.url}/v1/messages?beta=true`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(body),
  });

  const chunks: Uint8Array[] = [];

  await response.body?.pipeTo(
    new WritableStream<Uint8Array>({
      write(chunk) {
        chunks.push(chunk);
        finish.resolve();
      },
    }),
  );

  expect({
    status: response.status,
    contentType: response.headers.get('content-type'),
    chunks,
    text: Buffer.concat(chunks).toString('utf8'),
  }).toStrictEqual({
    status: 200,
    contentType: 'text/event-stream',
    chunks: expect.toSatisfyAll((chunk: unknown) => chunk instanceof Uint8Array),
    text: first + rest,
  });

  expect(refused).toStrictEqual([]);
  expect(model.requests).toStrictEqual([body]);

  expect({
    urls: ctx.calls,
    version: forwarded[0]?.headers.get('anthropic-version'),
    authorization: forwarded[0]?.headers.get('authorization'),
    body: await forwarded[0]?.text(),
  }).toStrictEqual({
    urls: ['https://api.anthropic.com/v1/messages?beta=true'],
    version: '2023-06-01',
    authorization: 'Bearer placeholder',
    body: JSON.stringify(body),
  });

  const day = {
    start: '2026-03-30',
    resetsAt: '2026-03-31T00:00:00.000Z',
    micros: 12,
    raise: null,
    trippedAt: null,
  };

  const month = { ...day, start: '2026-03-01', resetsAt: '2026-04-01T00:00:00.000Z' };

  expect(ctx.read()).toStrictEqual({
    version: 4,
    providers: { anthropic: { day, month } },
    routes: { preview: { day, month } },
    sandboxes: {},
  });
});

test('it forwards bytes and query to a local stand-in without following redirects', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });
  const seen: string[] = [];

  const upstream = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      const text = await request.text();

      seen.push(
        text,
        request.headers.get('anthropic-version') ?? '',
        request.headers.get('accept-encoding') ?? '',
      );

      return new Response('redirect', { status: 307, headers: { location: '/elsewhere' } });
    },
  });

  ctx.stack.defer(() => upstream.stop(true));

  const gateway = createGateway(
    { ...ctx.config, store: ctx.store },
    (url, init) => {
      seen.push(url);

      return fetch(upstream.url, init);
    },
    Date.now,
    ctx.writeLine,
  );

  ctx.stack.defer(gateway.stop);

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: gateway.answer });

  ctx.stack.defer(() => server.stop(true));

  const response = await fetch(new URL('/preview/v1/messages?beta=true', server.url), {
    method: 'POST',
    redirect: 'manual',
    body,
    headers: { 'anthropic-version': '2023-06-01' },
  });

  expect(response.status).toBe(307);

  expect(seen).toStrictEqual([
    'https://api.anthropic.com/v1/messages?beta=true',
    body,
    '2023-06-01',
    'identity',
  ]);

  const micros = body.length + 4096 + 50;

  expect(ctx.read()).toMatchObject({ providers: { anthropic: { day: { micros } } } });
});

test.each([
  ['/', 404],
  ['/preview/v1/messages/count_tokens', 403],
  ['/preview/v1/messages/batches', 403],
  ['/preview/~in.example/v1/messages', 403],
] as const)('it refuses %s before forwarding', async (target, status) => {
  const ctx = setupTest('2026-03-30');

  const response = await ctx.post(JSON.stringify({ model: ctx.config.model }), target);

  expect(response.status).toBe(status);
  expect(ctx.calls).toStrictEqual([]);
});

test('it refuses a request with two credential headers', async () => {
  const ctx = setupTest('2026-03-30');

  const response = await ctx.post(
    JSON.stringify({ model: ctx.config.model }),
    '/preview/v1/messages',
    { authorization: 'example', 'x-api-key': 'example' },
  );

  expect(response.status).toBe(400);
  expect(ctx.calls).toStrictEqual([]);
});

test.each([
  '{',
  '{}',
  '{"model":"other"}',
  String.raw`{"model":"other","mo\u0064el":"claude-haiku-5-5"}`,
])('it refuses malformed or mismatched model input %s', async (data) => {
  const ctx = setupTest('2026-03-30');

  const response = await ctx.post(data);

  expect(response.status).toBe(400);
  expect(ctx.calls).toStrictEqual([]);
});

test.each([
  { tools: [{ type: 'web_search_20250305', name: 'web_search' }] },
  { tools: [{ type: 'function', name: 'pick_plums' }] },
  { tools: [{ type: 'namespace', tools: [{ name: 'pick_plums' }] }] },
  { tools: [{ name: 'pick_plums', model: 'other' }] },
  { service_tier: 'priority' },
  { service_tier: 'default' },
  { models: [] },
  { fallbacks: [] },
  { route: 'alternate' },
  { plugins: [] },
  { speed: 'fast' },
  { inference_geo: 'us' },
])('it refuses unpriced options %j', async (fields) => {
  const ctx = setupTest('2026-03-30');

  const response = await ctx.post(JSON.stringify({ model: ctx.config.model, ...fields }));

  expect(response.status).toBe(400);
  expect(ctx.calls).toStrictEqual([]);
});

test.each([
  { tools: [{ name: 'pick_plums' }, { type: 'custom', name: 'wash_plums' }] },
  { service_tier: 'auto' },
  { service_tier: 'standard_only' },
])('it forwards priced options %j', async (fields) => {
  const ctx = setupTest('2026-03-30');

  ctx.setReply(() => Response.json({ usage: { input_tokens: 100, output_tokens: 4 } }));

  const response = await ctx.post(JSON.stringify({ model: ctx.config.model, ...fields }));

  expect(response.status).toBe(200);
  expect(ctx.calls).toStrictEqual(['https://api.anthropic.com/v1/messages']);
});

test('it tells the caller to remove the provider override', async () => {
  const ctx = setupTest('2026-03-30');

  const response = await ctx.post(JSON.stringify({ model: ctx.config.model, provider: {} }));
  const result = await response.json();

  expect(response.status).toBe(400);

  expect(result).toMatchObject({
    error: { message: 'The preview uses Anthropic for every request. Remove the provider field.' },
  });

  expect(ctx.calls).toStrictEqual([]);
});

test.each([
  [99_700, 10_006],
  [99_701, 50_028],
])('it prices all input classes with %i uncached tokens', async (input, micros) => {
  const ctx = setupTest('2026-03-30');

  ctx.setReply(() =>
    Response.json({
      usage: {
        input_tokens: input,
        cache_read_input_tokens: 100,
        cache_creation: { ephemeral_5m_input_tokens: 100, ephemeral_1h_input_tokens: 100 },
        output_tokens: 4,
      },
    }),
  );

  await ctx.post(JSON.stringify({ model: ctx.config.model }));

  expect(ctx.read()).toMatchObject({ routes: { preview: { month: { micros } } } });
});

test('it rounds each concurrent charge up to one micro', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model });

  ctx.setReply(() => Response.json({ usage: { input_tokens: 1, output_tokens: 0 } }));

  await Promise.all([ctx.post(body), ctx.post(body)]);

  expect(ctx.read()).toMatchObject({ providers: { anthropic: { day: { micros: 2 } } } });
});

test('it passes split events through and charges the last delta once', async () => {
  const ctx = setupTest('2026-03-30');

  const parts = [
    'data: {"type":"message_start","message":{"usage":{"input_tokens":100}}}\r\n\r',
    '\ndata: {"type":"message_delta","usage":{"output_tokens":1}}\n\n',
    'data: {"type":"message_delta","usage":{"output_tokens":4}}\n\ndata: {"type":"message_stop"}\n\n',
  ];

  ctx.setReply(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            for (const part of parts) {
              controller.enqueue(new TextEncoder().encode(part));
            }

            controller.close();
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  );

  const response = await ctx.post(JSON.stringify({ model: ctx.config.model }));
  const text = await response.text();

  expect(text).toBe(parts.join(''));
  expect(ctx.read()).toMatchObject({ providers: { anthropic: { day: { micros: 12 } } } });
  expect(ctx.lines).toStrictEqual([]);
});

test.each([
  {
    start: {},
    updates: [{ output_tokens: 8000 }, { output_tokens: 'x' }, { output_tokens: 8 }],
    output: 8000,
  },
  { start: {}, updates: [{ input_tokens: 'x' }, { input_tokens: 99, output_tokens: 8 }] },
  {
    start: { cache_creation: { ephemeral_1h_input_tokens: 8 } },
    updates: [
      { cache_creation: [] },
      { cache_creation: { ephemeral_1h_input_tokens: 7 }, output_tokens: 8 },
    ],
  },
  { start: {}, updates: [{ output_tokens: 16 }, { output_tokens: 1 }] },
  { start: {}, updates: [{ output_tokens: 16 }, { output_tokens: 1 }, { output_tokens: 18 }] },
  { start: {}, updates: [{ input_tokens: 99, output_tokens: 1 }] },
  {
    start: { cache_read_input_tokens: 8 },
    updates: [{ cache_read_input_tokens: 7, output_tokens: 1 }],
  },
  {
    start: { cache_creation_input_tokens: 8 },
    updates: [{ cache_creation_input_tokens: 7, output_tokens: 1 }],
  },
  {
    start: { cache_creation: { ephemeral_5m_input_tokens: 8 } },
    updates: [{ cache_creation: { ephemeral_5m_input_tokens: 7 }, output_tokens: 1 }],
  },
  {
    start: { cache_creation: { ephemeral_1h_input_tokens: 8 } },
    updates: [{ cache_creation: { ephemeral_1h_input_tokens: 7 }, output_tokens: 1 }],
  },
  {
    start: { cache_creation_input_tokens: 8 },
    updates: [{ cache_creation_input_tokens: 0, output_tokens: 1 }],
  },
  {
    start: { cache_creation_input_tokens: 8, cache_creation: { ephemeral_1h_input_tokens: 8 } },
    updates: [
      {
        input_tokens: 107,
        cache_creation_input_tokens: 0,
        cache_creation: { ephemeral_1h_input_tokens: 0 },
        output_tokens: 1,
      },
    ],
  },
  {
    start: { cache_creation_input_tokens: 8, cache_creation: { ephemeral_1h_input_tokens: 8 } },
    updates: [{ input_tokens: 108, cache_creation_input_tokens: 0, output_tokens: 1 }],
  },
  {
    start: { cache_creation_input_tokens: 8, cache_creation: { ephemeral_1h_input_tokens: 8 } },
    updates: [
      { cache_creation: [] },
      {
        input_tokens: 108,
        cache_creation_input_tokens: 0,
        cache_creation: { ephemeral_1h_input_tokens: 0 },
        output_tokens: 1,
      },
    ],
  },
])('it estimates the entire reply when a cumulative token count falls, case %#', async (row) => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  const events = [
    { type: 'message_start', message: { usage: { input_tokens: 100, ...row.start } } },
    ...row.updates.map((usage) => ({ type: 'message_delta', usage })),
    { type: 'message_stop' },
  ];

  const text = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');

  ctx.setReply(() => new Response(text, { headers: { 'content-type': 'text/event-stream' } }));

  const response = await ctx.post(body);
  const reply = await response.text();

  expect(reply).toBe(text);

  expect(ctx.read()).toMatchObject({
    providers: { anthropic: { day: { micros: body.length + 4096 + (row.output ?? 20) * 2.5 } } },
  });
});

test('it counts a cancelled stream once without logging a provider failure', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  ctx.setReply(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                'data: {"type":"message_start","message":{"usage":{"input_tokens":100}}}\n\n',
              ),
            );
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  );

  const response = await ctx.post(body);

  const reader = response.body?.getReader();

  await reader?.read();
  await reader?.cancel();

  expect(ctx.read()).toMatchObject({ routes: { preview: { day: { micros: 60 } } } });
  expect(ctx.lines).toStrictEqual(['{"event":"count.estimated","reason":"cut","micros":60}']);
});

test('it charges a pending reply once when cancellation follows shutdown', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  ctx.setReply(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                'data: {"type":"message_start","message":{"usage":{"input_tokens":100}}}\n\n',
              ),
            );
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  );

  const response = await ctx.post(body);

  const reader = response.body?.getReader();

  await reader?.read();

  ctx.gateway.stop();

  await reader?.cancel();

  expect(ctx.read()).toMatchObject({ routes: { preview: { day: { micros: 60 } } } });

  expect(ctx.lines).toStrictEqual([
    '{"event":"count.cut_off","replies":1}',
    '{"event":"count.estimated","reason":"shutdown","micros":60}',
  ]);
});

test('it records an error-only stream without logging its text or charging it', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  ctx.setReply(
    () =>
      new Response('data: {"type":"error","error":{"message":"invented private reply"}}\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      }),
  );

  const response = await ctx.post(body);

  await response.text();

  expect(ctx.read()).toMatchObject({ routes: { preview: { day: { micros: 0 } } } });
  expect(ctx.lines).toStrictEqual(['{"event":"upstream.stream_error"}']);
});

test('it estimates the charge of an error stream that also holds data other than JSON', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  ctx.setReply(
    () =>
      new Response('data: {"type":"error"}\n\ndata: [DONE]\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      }),
  );

  const response = await ctx.post(body);

  await response.text();

  expect(ctx.read()).toMatchObject({
    routes: { preview: { day: { micros: body.length + 4096 + 50 } } },
  });
});

test('it logs a failed request and its bound without request or exception contents', async () => {
  const ctx = setupTest('2026-03-30');

  const body = JSON.stringify({
    model: ctx.config.model,
    max_tokens: 20,
    messages: [{ role: 'user', content: 'invented private message' }],
  });

  ctx.setReply(() => {
    throw new Error('invented private exception');
  });

  const response = await ctx.post(body, '/preview/v1/messages?example=private', {
    'x-api-key': 'invented test value',
  });

  const micros = body.length + 4096 + 50;

  expect(response.status).toBe(502);
  expect(ctx.read()).toMatchObject({ routes: { preview: { day: { micros } } } });

  expect(ctx.lines).toStrictEqual([
    '{"event":"upstream.failed"}',
    JSON.stringify({ event: 'count.estimated', reason: 'upstream_failed', micros }),
  ]);
});

test.each([
  { type: 'image', source: { type: 'url', url: 'https://example.invalid/a' } },
  {
    type: 'document',
    source: {
      type: 'content',
      content: [{ type: 'image', source: { type: 'url', url: 'https://example.invalid/a' } }],
    },
  },
  {
    type: 'tool_result',
    content: [
      {
        type: 'document',
        source: {
          type: 'content',
          content: [{ type: 'image', source: { type: 'url', url: 'https://example.invalid/a' } }],
        },
      },
    ],
  },
])('it logs a lost count for an unbounded $type on upstream failure', async (block) => {
  const ctx = setupTest('2026-03-30');

  ctx.setReply(() => {
    throw new Error('offline');
  });

  await ctx.post(
    JSON.stringify({
      model: ctx.config.model,
      max_tokens: 20,
      messages: [{ content: [block] }],
    }),
  );

  expect(ctx.read()).toMatchObject({ lost: true });

  expect(ctx.lines).toStrictEqual([
    '{"event":"upstream.failed"}',
    '{"event":"count.lost","reason":"upstream_failed"}',
  ]);
});

test('it estimates a content document with text and an inline image on upstream failure', async () => {
  const ctx = setupTest('2026-03-30');

  const content = [
    { type: 'text', text: 'A fruit' },
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AQID' } },
  ];

  const body = JSON.stringify({
    model: ctx.config.model,
    max_tokens: 20,
    messages: [{ content: [{ type: 'document', source: { type: 'content', content } }] }],
  });

  ctx.setReply(() => {
    throw new Error('offline');
  });

  await ctx.post(body);

  const micros = body.length + 4096 + 50;

  expect(ctx.read()).toMatchObject({ routes: { preview: { day: { micros } } } });

  expect(ctx.lines).toStrictEqual([
    '{"event":"upstream.failed"}',
    JSON.stringify({ event: 'count.estimated', reason: 'upstream_failed', micros }),
  ]);
});

test('it forwards again when an operator clears a lost count without restarting', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model });

  ctx.setReply(() => {
    throw new Error('offline');
  });

  await ctx.post(body);

  ctx.clearLost();
  ctx.setReply(() => Response.json({ usage: { input_tokens: 100, output_tokens: 4 } }));

  const response = await ctx.post(body);

  expect(response.status).toBe(200);
  expect(ctx.calls).toHaveLength(2);
  expect(ctx.read()).toMatchObject({ providers: { anthropic: { day: { micros: 12 } } } });
  expect(ctx.read()).not.toHaveProperty('lost');
});

test('it logs a stored lost count on restart', async () => {
  const ctx = setupTest('2026-03-30');

  ctx.setReply(() => {
    throw new Error('offline');
  });

  await ctx.post(
    JSON.stringify({
      model: ctx.config.model,
      max_tokens: 20,
      messages: [{ content: [{ type: 'image', source: { type: 'url' } }] }],
    }),
  );

  ctx.lines.length = 0;

  ctx.open();

  expect(ctx.lines).toStrictEqual(['{"event":"count.lost","reason":"stored"}']);
});

test('it refuses after restart when an unbounded reply was lost', async () => {
  const ctx = setupTest('2026-03-30');

  ctx.setReply(() => {
    throw new Error('offline');
  });

  await ctx.post(
    JSON.stringify({
      model: ctx.config.model,
      max_tokens: 20,
      messages: [{ content: [{ type: 'image', source: { type: 'url' } }] }],
    }),
  );

  const restarted = ctx.open();

  const response = await restarted.answer(
    new Request('http://localhost/preview/v1/messages', {
      method: 'POST',
      body: JSON.stringify({ model: ctx.config.model }),
    }),
  );

  expect(response.status).toBe(503);
  expect(ctx.read()).toMatchObject({ lost: true });
  expect(ctx.calls).toHaveLength(1);
});

test('it logs both provider limits when one charge reaches them together', async () => {
  const ctx = setupTest('2026-03-30');

  ctx.setReply(() => Response.json({ usage: { input_tokens: 0, output_tokens: 4_000_000 } }));

  await ctx.post(JSON.stringify({ model: ctx.config.model }));

  expect(ctx.lines).toStrictEqual(['{"event":"limit.reached","periods":["day","month"]}']);
});

test.each([
  ['2026-03-30T23:59:59Z', 'provider_day'],
  ['2026-03-31T00:00:00Z', 'provider_month'],
])('it reports the first active provider limit on restart at %s', async (time, counter) => {
  const ctx = setupTest('2026-03-30');

  ctx.setReply(() => Response.json({ usage: { input_tokens: 0, output_tokens: 4_000_000 } }));

  await ctx.post(JSON.stringify({ model: ctx.config.model }));

  ctx.setTime(time);

  const restarted = ctx.open();

  const response = await restarted.answer(
    new Request('http://localhost/preview/v1/messages', {
      method: 'POST',
      body: JSON.stringify({ model: ctx.config.model }),
    }),
  );

  const result = await response.json();

  expect(response.status).toBe(403);

  expect(result).toMatchObject({
    error: { type: 'limit_reached', counter, provider: 'anthropic', route: 'preview' },
  });
});

test('it resets both limits at UTC month start', async () => {
  const ctx = setupTest('2026-03-30');

  ctx.setReply(() => Response.json({ usage: { input_tokens: 0, output_tokens: 4_000_000 } }));

  await ctx.post(JSON.stringify({ model: ctx.config.model }));

  ctx.setTime('2026-04-01T00:00:00Z');
  ctx.setReply(() => Response.json({ usage: { input_tokens: 0, output_tokens: 0 } }));

  const response = await ctx.gateway.answer(
    new Request('http://localhost/preview/v1/messages', {
      method: 'POST',
      body: JSON.stringify({ model: ctx.config.model }),
    }),
  );

  expect(response.status).toBe(200);

  expect(ctx.read()).toMatchObject({
    providers: { anthropic: { day: { micros: 0 }, month: { micros: 0 } } },
  });
});

test('it refuses a damaged store without replacing or logging its contents', async () => {
  const ctx = setupTest('2026-03-30');

  writeFileSync(ctx.store, 'invented private contents');

  const response = await ctx.post(JSON.stringify({ model: ctx.config.model }));

  expect(response.status).toBe(503);
  expect(readFileSync(ctx.store, 'utf8')).toBe('invented private contents');
  expect(ctx.lines).toStrictEqual(['{"event":"counter.read_failed"}']);
});

test('it refuses to start with a damaged store', () => {
  const ctx = setupTest('2026-03-30');

  writeFileSync(ctx.store, '{}');

  expect(ctx.open).toThrow('Invalid preview counter');
  expect(ctx.lines).toStrictEqual(['{"event":"counter.read_failed"}']);
});

test('it logs a failed update when the counter becomes unreadable during a charge', async () => {
  const ctx = setupTest('2026-03-30');

  ctx.setReply(() => {
    writeFileSync(ctx.store, 'invented private contents');

    return Response.json({ usage: { input_tokens: 10, output_tokens: 1 } });
  });

  await ctx.post(JSON.stringify({ model: ctx.config.model }));

  expect(ctx.lines).toStrictEqual([
    '{"event":"counter.read_failed"}',
    '{"event":"count.lost","reason":"update_failed"}',
  ]);
});

test('it refuses before forwarding if the counter cannot be marked', async () => {
  const ctx = setupTest('2026-03-30');

  mkdirSync(`${ctx.store}.part`);

  const response = await ctx.post(JSON.stringify({ model: ctx.config.model }));

  expect(response.status).toBe(503);
  expect(ctx.calls).toStrictEqual([]);
  expect(ctx.lines).toStrictEqual(['{"event":"counter.write_failed"}']);
});

test('it preserves prior charges and refuses after a failed write and restart', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model });

  ctx.setReply(() => Response.json({ usage: { input_tokens: 100, output_tokens: 4 } }));

  await ctx.post(body);

  ctx.setReply(() => {
    mkdirSync(`${ctx.store}.part`);

    return Response.json({ usage: { input_tokens: 10, output_tokens: 1 } });
  });

  await ctx.post(body);

  rmSync(`${ctx.store}.part`, { recursive: true });

  const response = await ctx
    .open()
    .answer(new Request('http://localhost/preview/v1/messages', { method: 'POST', body }));

  expect(response.status).toBe(503);
  expect(ctx.calls).toHaveLength(2);

  expect(ctx.read()).toMatchObject({
    version: 4,
    lost: true,
    providers: { anthropic: { day: { micros: 12 } } },
  });
});

test('it requires a restart after a charge write fails even if the operator clears the mark', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model });

  ctx.setReply(() => {
    mkdirSync(`${ctx.store}.part`);

    return Response.json({ usage: { input_tokens: 10, output_tokens: 1 } });
  });

  await ctx.post(body);

  rmSync(`${ctx.store}.part`, { recursive: true });

  ctx.clearLost();

  const response = await ctx.post(body);
  const refusal: unknown = await response.json();

  expect(response.status).toBe(503);
  expect(ctx.calls).toHaveLength(1);

  expect(refusal).toMatchObject({
    error: { message: expect.stringContaining('restart') },
  });
});

test('it refuses while another reply is pending even if the operator clears a lost count', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model });

  const stream = new TransformStream<Uint8Array, Uint8Array>();

  ctx.setReply(
    () => new Response(stream.readable, { headers: { 'content-type': 'text/event-stream' } }),
  );

  const first = await ctx.post(body);

  ctx.setReply(() => new Response(null));

  await ctx.post(body);

  ctx.clearLost();

  const response = await ctx.post(body);
  const refusal: unknown = await response.json();

  await first.body?.cancel();

  expect(response.status).toBe(503);
  expect(ctx.calls).toHaveLength(2);
  expect(ctx.read()).toMatchObject({ lost: true });

  expect(refusal).toMatchObject({
    error: { message: expect.stringContaining('pending') },
  });
});

test('it retains a lost mark when an overlapping stream settles successfully', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model });

  const stream = new TransformStream<Uint8Array, Uint8Array>();

  const writer = stream.writable.getWriter();

  ctx.setReply(
    () => new Response(stream.readable, { headers: { 'content-type': 'text/event-stream' } }),
  );

  const first = await ctx.post(body);

  ctx.setReply(() => new Response(null));

  await ctx.post(body);

  const reading = first.text();

  await writer.write(new TextEncoder().encode('data: {"type":"error"}\n\n'));
  await writer.close();

  await reading;

  const response = await ctx
    .open()
    .answer(new Request('http://localhost/preview/v1/messages', { method: 'POST', body }));

  expect(response.status).toBe(503);
  expect(ctx.calls).toHaveLength(2);
  expect(ctx.read()).toMatchObject({ lost: true });
});

test('it refuses model listings before forwarding', async () => {
  const ctx = setupTest('2026-03-30');

  const response = await ctx.gateway.answer(new Request('http://localhost/preview/v1/models'));

  expect(response.status).toBe(403);
  expect(ctx.calls).toStrictEqual([]);
});

test('it charges final usage when the reader cancels before transport EOF', async () => {
  const ctx = setupTest('2026-03-30');

  const events = [
    'data: {"type":"message_start","message":{"usage":{"input_tokens":100}}}',
    'data: {"type":"message_delta","usage":{"output_tokens":4}}',
    'data: {"type":"message_stop"}',
    '',
  ];

  ctx.setReply(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(events.join('\n\n')));
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  );

  const response = await ctx.post(JSON.stringify({ model: ctx.config.model, max_tokens: 20 }));

  const reader = response.body?.getReader();

  await reader?.read();
  await reader?.cancel();

  expect(ctx.read()).toMatchObject({ providers: { anthropic: { day: { micros: 12 } } } });
  expect(ctx.lines).toStrictEqual([]);
});

test.each([null, '', 'data: {"type":"ping"}\n\n'])(
  'it estimates a successful stream with no usage for %j',
  async (text) => {
    const ctx = setupTest('2026-03-30');
    const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

    ctx.setReply(() => new Response(text, { headers: { 'content-type': 'text/event-stream' } }));

    const response = await ctx.post(body);

    await response.text();

    expect(ctx.read()).toMatchObject({
      providers: { anthropic: { day: { micros: body.length + 4096 + 50 } } },
    });
  },
);

test('it refuses when another reply trips the limit during upload', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model });

  const upload = new TransformStream<Uint8Array, Uint8Array>();

  const writer = upload.writable.getWriter();

  ctx.setReply(() => Response.json({ usage: { input_tokens: 0, output_tokens: 4_000_000 } }));

  const pending = ctx.gateway.answer(
    new Request('http://localhost/preview/v1/messages', { method: 'POST', body: upload.readable }),
  );

  await ctx.post(body);
  await writer.write(new TextEncoder().encode(body));
  await writer.close();

  const response = await pending;

  expect(response.status).toBe(403);
  expect(ctx.calls).toHaveLength(1);
});

test.each([500, 502, 504])('it estimates spend and relays an upstream %i', async (status) => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });
  const micros = body.length + 4096 + 50;

  ctx.setReply(() => new Response('interrupted', { status }));

  const response = await ctx.post(body);

  expect([response.status, await response.text()]).toStrictEqual([status, 'interrupted']);
  expect(ctx.read()).toMatchObject({ providers: { anthropic: { month: { micros } } } });

  expect(ctx.lines).toStrictEqual([
    JSON.stringify({ event: 'count.estimated', reason: 'upstream_failed', micros }),
    JSON.stringify({ event: 'upstream.failed', status }),
  ]);
});

test.each([401, 429, 503, 529])('it logs only the status of a free %i', async (status) => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  ctx.setReply(() => new Response('invented private reply', { status }));

  const response = await ctx.post(body);
  const text = await response.text();

  expect([response.status, text]).toStrictEqual([status, 'invented private reply']);
  expect(ctx.lines).toStrictEqual([JSON.stringify({ event: 'upstream.refused', status })]);
  expect(ctx.read()).toMatchObject({ providers: { anthropic: { month: { micros: 0 } } } });
});

test('it estimates a truncated compressed body even if the readable prefix holds usage', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });
  const compressed = Bun.gzipSync(JSON.stringify({ usage: { input_tokens: 1, output_tokens: 1 } }));

  ctx.setReply(
    () => new Response(compressed.slice(0, -6), { headers: { 'content-encoding': 'gzip' } }),
  );

  const response = await ctx.post(body);

  expect(response.status).toBe(502);

  expect(ctx.lines).toStrictEqual([
    '{"event":"upstream.body_failed"}',
    JSON.stringify({
      event: 'count.estimated',
      reason: 'body_failed',
      micros: body.length + 4096 + 50,
    }),
  ]);

  expect(ctx.read()).toMatchObject({
    providers: { anthropic: { day: { micros: body.length + 4096 + 50 } } },
  });
});

test('it uses the byte bound when a stream breaks before its first event', async () => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  ctx.setReply(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new Error('cut'));
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  );

  const response = await ctx.post(body);

  await expect(response.text()).rejects.toThrow('cut');

  expect(ctx.lines).toStrictEqual([
    '{"event":"upstream.body_failed"}',
    JSON.stringify({ event: 'count.estimated', reason: 'cut', micros: body.length + 4096 + 50 }),
  ]);

  expect(ctx.read()).toMatchObject({
    providers: { anthropic: { day: { micros: body.length + 4096 + 50 } } },
  });
});

test.each([
  { total: 3000, split: null, micros: 600 },
  { total: 3000, split: { ephemeral_5m_input_tokens: 1000 }, micros: 525 },
  {
    total: 1000,
    split: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 2000 },
    micros: 525,
  },
  {
    total: 3000,
    split: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 500 },
    micros: 525,
  },
])('it charges writes without a cache lifetime at one hour, case %#', async (entry) => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  ctx.setReply(() =>
    Response.json({
      usage: {
        input_tokens: 0,
        output_tokens: 0,
        cache_creation_input_tokens: entry.total,
        cache_creation: entry.split,
      },
    }),
  );

  await ctx.post(body);

  expect(ctx.read()).toMatchObject({ providers: { anthropic: { day: { micros: entry.micros } } } });
});

test.each([
  { input_tokens: -1 },
  { output_tokens: '3' },
  { cache_read_input_tokens: 0.5 },
  { cache_creation: [] },
  { cache_creation: { ephemeral_1h_input_tokens: -1 } },
  { cache_creation_input_tokens: Number.MAX_SAFE_INTEGER + 1 },
])('it estimates the entire reply for malformed usage, case %#', async (fields) => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  ctx.setReply(() => Response.json({ usage: { input_tokens: 100, output_tokens: 3, ...fields } }));

  await ctx.post(body);

  expect(ctx.read()).toMatchObject({
    providers: { anthropic: { day: { micros: body.length + 4096 + 50 } } },
  });
});

test.each([
  ['', 50_552],
  ['data: {"type":"message_stop"}\n\n', 50_522],
])('it keeps input counts across null deltas with stream ending %j', async (ending, micros) => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  const events = [
    {
      type: 'message_start',
      message: {
        usage: {
          input_tokens: 99_000,
          cache_creation_input_tokens: 1001,
          cache_read_input_tokens: 20,
        },
      },
    },
    { type: 'message_delta', usage: { output_tokens: 5, cache_read_input_tokens: null } },
    { type: 'message_delta', usage: { output_tokens: 8, cache_creation_input_tokens: null } },
  ];

  const text = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');

  ctx.setReply(
    () => new Response(text + ending, { headers: { 'content-type': 'text/event-stream' } }),
  );

  const response = await ctx.post(body);

  await response.text();

  expect(ctx.read()).toMatchObject({ providers: { anthropic: { month: { micros } } } });
});

test.each([
  { cache: {}, micros: 51_520 },
  { cache: { ephemeral_5m_input_tokens: 80, ephemeral_1h_input_tokens: null }, micros: 51_570 },
  { cache: { ephemeral_1h_input_tokens: 2100 }, micros: 51_620 },
  { cache: { ephemeral_1h_input_tokens: 0 }, micros: 51_520 },
  { cache: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 2000 }, micros: 51_520 },
  { cache: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 3000 }, micros: 52_145 },
])('it charges $micros micros after a partial cache update', async (row) => {
  const micros = row.micros;
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });
  const usage = { input_tokens: 99_000, cache_creation: { ephemeral_1h_input_tokens: 2000 } };

  const events = [
    { type: 'message_start', message: { usage } },
    { type: 'message_delta', usage: { output_tokens: 8, cache_creation: row.cache } },
    { type: 'message_stop' },
  ];

  const text = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');

  ctx.setReply(() => new Response(text, { headers: { 'content-type': 'text/event-stream' } }));

  const response = await ctx.post(body);

  await response.text();

  expect(ctx.read()).toMatchObject({ providers: { anthropic: { month: { micros } } } });
});

test.each([
  { hour: 0, micros: 51_770 },
  { hour: 2000, micros: 52_145 },
])('it keeps the reported write total with $hour known one-hour writes', async (row) => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  const usage = {
    input_tokens: 99_000,
    cache_creation_input_tokens: 3000,
    cache_creation: { ephemeral_1h_input_tokens: row.hour },
  };

  const cache = { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 2000 };

  const events = [
    { type: 'message_start', message: { usage } },
    { type: 'message_delta', usage: { output_tokens: 8, cache_creation: cache } },
    { type: 'message_stop' },
  ];

  const text = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');

  ctx.setReply(() => new Response(text, { headers: { 'content-type': 'text/event-stream' } }));

  const response = await ctx.post(body);

  await response.text();

  expect(ctx.read()).toMatchObject({
    providers: { anthropic: { month: { micros: row.micros } } },
  });
});

test.each([
  { input_tokens: 98_000, cache_creation_input_tokens: 3000, cache_creation: [] },
  { input_tokens: -1, cache_read_input_tokens: 101_000 },
  { cache_creation: { ephemeral_5m_input_tokens: 101_000, ephemeral_1h_input_tokens: -1 } },
])('it keeps valid prompt and output floors in malformed usage, case %#', async (fields) => {
  const ctx = setupTest('2026-03-30');

  ctx.setReply(() => Response.json({ usage: { ...fields, output_tokens: 40 } }));

  await ctx.post(JSON.stringify({ model: ctx.config.model, max_tokens: 20 }));

  expect(ctx.read()).toMatchObject({ providers: { anthropic: { day: { micros: 101_100 } } } });
});

test.each([
  {
    start: { input_tokens: 98_000, cache_creation: [] },
    update: { input_tokens: -1, cache_read_input_tokens: 3000 },
  },
  {
    start: { cache_creation_input_tokens: 98_000 },
    update: { cache_creation_input_tokens: -1, cache_read_input_tokens: 3000 },
  },
  {
    start: { cache_creation: { ephemeral_5m_input_tokens: 98_000 } },
    update: { cache_creation: { ephemeral_5m_input_tokens: -1 }, input_tokens: 3000 },
  },
  {
    start: { cache_creation_input_tokens: 100_000 },
    update: { cache_creation_input_tokens: 3000, input_tokens: 98_000, cache_creation: [] },
  },
])('it keeps independent counts across malformed stream updates, case %#', async (row) => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });
  const usage = { ...row.start, output_tokens: 40 };

  const events = [
    { type: 'message_start', message: { usage } },
    { type: 'message_delta', usage: row.update },
    { type: 'message_stop' },
  ];

  const text = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');

  ctx.setReply(() => new Response(text, { headers: { 'content-type': 'text/event-stream' } }));

  const response = await ctx.post(body);

  await response.text();

  expect(ctx.read()).toMatchObject({ providers: { anthropic: { day: { micros: 101_100 } } } });
});

test.each([
  {
    start: {
      input_tokens: 97_000,
      cache_creation_input_tokens: 2000,
      cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 2000 },
    },
    update: {
      input_tokens: 99_000,
      cache_creation_input_tokens: 0,
      cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 },
    },
    micros: 10_104,
  },
  {
    start: { input_tokens: 97_000, cache_creation: { ephemeral_1h_input_tokens: 2000 } },
    update: { input_tokens: 99_000, cache_creation: { ephemeral_1h_input_tokens: 0 } },
    micros: 10_104,
  },
  {
    start: { input_tokens: 97_000, cache_creation: { ephemeral_1h_input_tokens: 2000 } },
    update: { cache_read_input_tokens: 3000, cache_creation: { ephemeral_1h_input_tokens: 0 } },
    micros: 10_114,
  },
  {
    start: { input_tokens: 97_000, cache_creation: { ephemeral_1h_input_tokens: 2000 } },
    update: { input_tokens: 101_000, cache_creation: { ephemeral_1h_input_tokens: 0 } },
    micros: 51_520,
  },
  {
    start: { input_tokens: 98_000, cache_creation_input_tokens: 3000 },
    update: { input_tokens: 12 },
    micros: 101_050,
  },
  {
    start: { input_tokens: 100_000 },
    update: { input_tokens: 2000, cache_read_input_tokens: 98_000 },
    micros: 100_050,
  },
  {
    start: { input_tokens: 2000, cache_read_input_tokens: 98_000 },
    update: { input_tokens: 101_000, cache_read_input_tokens: 0 },
    micros: 101_050,
  },
  {
    start: { cache_creation_input_tokens: 100_000 },
    update: { cache_creation_input_tokens: 2000, cache_read_input_tokens: 98_000 },
    micros: 100_050,
  },
  {
    start: { cache_creation_input_tokens: 100_000 },
    update: { cache_creation_input_tokens: 2000, input_tokens: 98_000 },
    micros: 100_050,
  },
  {
    start: { cache_creation: { ephemeral_1h_input_tokens: 100_000 } },
    update: { cache_creation: { ephemeral_1h_input_tokens: 2000 }, input_tokens: 98_000 },
    micros: 100_050,
  },
])('it keeps the largest prompt total when a count falls, case %#', async (row) => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  const events = [
    { type: 'message_start', message: { usage: row.start } },
    { type: 'message_delta', usage: { ...row.update, output_tokens: 8 } },
    { type: 'message_stop' },
  ];

  const text = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');

  ctx.setReply(() => new Response(text, { headers: { 'content-type': 'text/event-stream' } }));

  const response = await ctx.post(body);

  await response.text();

  expect(ctx.read()).toMatchObject({ providers: { anthropic: { day: { micros: row.micros } } } });
});

test.each([
  { short: 2000, hour: 0, later: [], micros: 9954 },
  { short: 1200, hour: 800, later: [{ output_tokens: 10 }], micros: 10_015 },
  {
    short: 2000,
    hour: 0,
    later: [{ cache_creation: { ephemeral_1h_input_tokens: 400 } }],
    micros: 10_024,
  },
  {
    short: 1200,
    hour: 800,
    later: [{ cache_creation_input_tokens: 3000 }],
    micros: 52_070,
  },
])('it retains known cache durations after writes move to input, case %#', async (row) => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  const usage = {
    input_tokens: 97_000,
    cache_creation_input_tokens: 2000,
    cache_creation: { ephemeral_5m_input_tokens: row.short, ephemeral_1h_input_tokens: row.hour },
  };

  const update = {
    input_tokens: 99_000,
    cache_creation_input_tokens: 0,
    cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 },
    output_tokens: 8,
  };

  const events = [
    { type: 'message_start', message: { usage } },
    { type: 'message_delta', usage: update },
    ...row.later.map((delta) => ({ type: 'message_delta', usage: delta })),
    { type: 'message_stop' },
  ];

  const text = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');

  ctx.setReply(() => new Response(text, { headers: { 'content-type': 'text/event-stream' } }));

  const response = await ctx.post(body);

  await response.text();

  expect(ctx.read()).toMatchObject({ providers: { anthropic: { day: { micros: row.micros } } } });
});

test.each([
  { raise: null, trippedAt: '2026-03-30T10:00:00.000Z', monthLimit: 2 },
  { raise: 3, trippedAt: null, monthLimit: 4 },
])('it enforces configured limits on restart with legacy raise $raise', async (row) => {
  const ctx = setupTest('2026-03-30');
  const body = JSON.stringify({ model: ctx.config.model, max_tokens: 20 });

  ctx.config.limits.month = row.monthLimit;

  const day = {
    start: '2026-03-30',
    resetsAt: '2026-03-31T00:00:00.000Z',
    micros: 2_000_001,
    raise: row.raise,
    trippedAt: row.trippedAt,
  };

  const month = { ...day, start: '2026-03-01', resetsAt: '2026-04-01T00:00:00.000Z' };

  const stored = {
    version: 4,
    providers: { anthropic: { day, month } },
    routes: { preview: { day: { ...day, trippedAt: null }, month: { ...month, trippedAt: null } } },
    sandboxes: {},
    lastLimitRevision: 0,
  };

  writeFileSync(ctx.store, JSON.stringify(stored));

  const restarted = ctx.open();

  const response = await restarted.answer(
    new Request('http://localhost/preview/v1/messages', { method: 'POST', body }),
  );

  expect(response.status).toBe(403);
  expect(ctx.calls).toStrictEqual([]);

  const expectedDay = { ...day, trippedAt: row.trippedAt ?? '2026-03-30T00:00:00.000Z' };

  expect(ctx.read()).toStrictEqual({
    ...stored,
    providers: { anthropic: { day: expectedDay, month } },
  });
});

test('it takes the price boundary and spending limits from the checked-in configuration', () => {
  const settings = readFileSync(join(import.meta.dir, 'config.yaml'), 'utf8');

  const changed = settings
    .replace('day: 2, month: 2', 'day: 1, month: 3')
    .replace('over_tokens: 100000', 'over_tokens: 75000')
    .replace('input: 0.1', 'input: 0.3');

  const config = parseConfig(changed);

  expect(config.limits).toStrictEqual({ day: 1, month: 3 });
  expect(config.prices.input).toBe(0.3);
  expect(config.prices.long_prompt.over_tokens).toBe(75_000);
});

test('it rejects an alternate upstream', () => {
  const settings = readFileSync(join(import.meta.dir, 'config.yaml'), 'utf8');

  expect(() => parseConfig(settings.replace('api.anthropic.com', 'example.invalid'))).toThrow();
});
