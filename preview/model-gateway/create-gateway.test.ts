import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGateway } from './create-gateway.ts';
import { parseConfig } from './parse-config.ts';

function setupTest() {
  const settings = readFileSync(join(import.meta.dir, 'config.yaml'), 'utf8');
  const config = parseConfig(settings);
  const path = '/preview/v1/messages';
  const body = JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 20 });

  const start =
    'data: {"type":"message_start","message":{"usage":{"input_tokens":100,"output_tokens":1}}}\r\n\r\n';

  const delta = 'data: {"type":"message_delta","usage":{"output_tokens":4}}\n\n';
  const stop = 'data: {"type":"message_stop"}\n\n';
  const headers = { 'content-type': 'text/event-stream' };
  const directory = mkdtempSync(join(tmpdir(), 'gateway-'));

  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));

  const store = join(directory, 'count.json');
  let now = Date.parse('2026-03-30T12:00:00Z');
  const calls: string[] = [];
  const usage = { input_tokens: 1, output_tokens: 0 };
  let reply = () => Response.json({ usage });

  const send = (url: string) => {
    calls.push(url);

    return Promise.resolve().then(() => reply());
  };

  const open = () => createGateway({ ...config, store }, send, () => now);
  const gateway = open();

  const post = (data = body, target = path, extra: Record<string, string> = {}) =>
    gateway.answer(
      new Request(`http://localhost${target}`, { method: 'POST', body: data, headers: extra }),
    );

  type Periods = Record<'day' | 'month', { micros: number }>;

  const read = (): {
    routes: { preview: Periods };
    providers: { anthropic: Periods };
    lost?: true;
  } => JSON.parse(readFileSync(store, 'utf8'));

  return {
    config,
    path,
    body,
    start,
    delta,
    stop,
    headers,
    store,
    calls,
    open,
    gateway,
    post,
    read,
    setTime: (time: string) => {
      now = Date.parse(time);
    },
    setReply: (next: () => Response) => {
      reply = next;
    },
  };
}

test('it forwards bytes and query to a local stand-in without following redirects', async () => {
  const ctx = setupTest();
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

  onTestFinished(() => upstream.stop(true));

  const gateway = createGateway(
    { ...ctx.config, store: ctx.store },
    (url, init) => {
      seen.push(url);

      return fetch(upstream.url, init);
    },
    Date.now,
  );

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: gateway.answer });

  onTestFinished(() => server.stop(true));

  const response = await fetch(new URL('/preview/~in.example/v1/messages?beta=true', server.url), {
    method: 'POST',
    redirect: 'manual',
    body: ctx.body,
    headers: { 'anthropic-version': '2023-06-01' },
  });

  expect(response.status).toBe(307);

  expect(seen).toStrictEqual([
    'https://api.anthropic.com/v1/messages?beta=true',
    ctx.body,
    '2023-06-01',
    'identity',
  ]);

  expect(ctx.read().providers.anthropic.day.micros).toBe(0);
});

test('it refuses unsupported calls before forwarding', async () => {
  const ctx = setupTest();

  const unknownRoute = await ctx.post(ctx.body, '/');

  expect(unknownRoute.status).toBe(404);

  const batch = await ctx.post(ctx.body, '/preview/v1/messages/batches');

  expect(batch.status).toBe(403);

  const mixedHeaders = await ctx.post(ctx.body, ctx.path, {
    authorization: 'example',
    'x-api-key': 'example',
  });

  expect(mixedHeaders.status).toBe(400);

  for (const data of [
    '{',
    '{}',
    '{"model":"other"}',
    String.raw`{"model":"other","mo\u0064el":"claude-haiku-5-5"}`,
    ...[
      { tools: [{ type: 'namespace', tools: [{ type: 'web_search' }] }] },
      { provider: {} },
      { service_tier: 'priority' },
      { models: [] },
      { speed: 'fast' },
      { inference_geo: 'us' },
    ].map((fields) => JSON.stringify({ model: ctx.config.model, ...fields })),
  ]) {
    const invalid = await ctx.post(data);

    expect(invalid.status).toBe(400);
  }

  expect(ctx.calls).toStrictEqual([]);
});

test('it prices all input classes on each side of the long prompt threshold', async () => {
  const ctx = setupTest();

  for (const input of [99_700, 99_701]) {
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

    await ctx.post();
  }

  expect(ctx.read().routes.preview.month.micros).toBe(10_006 + 50_028);

  ctx.setReply(() => Response.json({ usage: { input_tokens: 1, output_tokens: 0 } }));

  await Promise.all([ctx.post(), ctx.post()]);

  expect(ctx.read().providers.anthropic.day.micros).toBe(60_036);
});

test('it waits for message_stop and charges the last delta once', async () => {
  const ctx = setupTest();
  const text = ctx.start + ctx.delta + ctx.delta + ctx.stop;

  ctx.setReply(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            for (const part of [
              text.slice(0, 8),
              text.slice(8, ctx.start.length - 1),
              text.slice(ctx.start.length - 1),
            ]) {
              controller.enqueue(new TextEncoder().encode(part));
            }

            controller.close();
          },
        }),
        { headers: ctx.headers },
      ),
  );

  const response = await ctx.post();
  const responseBody = await response.text();

  expect(responseBody).toBe(text);
  expect(ctx.read().providers.anthropic.day.micros).toBe(12);
});

test.each(['cancel', 'shutdown'])('it charges a cut reply once on %s', async (mode) => {
  const ctx = setupTest();

  ctx.setReply(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(ctx.start));
          },
        }),
        { headers: ctx.headers },
      ),
  );

  const response = await ctx.post();

  const reader = response.body?.getReader();

  await reader?.read();

  if (mode === 'shutdown') {
    ctx.gateway.stop();
  }

  await reader?.cancel();

  ctx.gateway.stop();

  expect(ctx.read().routes.preview.day.micros).toBe(60);
});

test('it skips error-only streams and estimates a reply missing its stop', async () => {
  const ctx = setupTest();

  ctx.setReply(() => new Response('data: {"type":"error"}\n\n', { headers: ctx.headers }));

  const error = await ctx.post();

  await error.text();

  ctx.setReply(() => new Response(ctx.start + ctx.delta, { headers: ctx.headers }));

  const response = await ctx.post();

  await response.text();

  expect(ctx.read().routes.preview.day.micros).toBe(60);
});

test('it charges a failed request by bytes and persists the lost mark for an unbounded one', async () => {
  const ctx = setupTest();

  ctx.setReply(() => {
    throw new Error('offline');
  });

  const failed = await ctx.post();

  expect(failed.status).toBe(502);
  expect(ctx.read().routes.preview.day.micros).toBe(ctx.body.length + 4096 + 50);

  await ctx.post(
    JSON.stringify({
      model: ctx.config.model,
      max_tokens: 20,
      messages: [{ content: [{ type: 'image', source: { type: 'url' } }] }],
    }),
  );

  expect(ctx.read().lost).toBe(true);

  const restarted = ctx.open();

  const response = await restarted.answer(new Request('http://localhost/preview/v1/models'));

  expect(response.status).toBe(503);
  expect(ctx.calls).toHaveLength(2);
});

test('it reads the released counter after restart and refuses day before month until UTC resets', async () => {
  const ctx = setupTest();

  const count = {
    start: '2026-03-30',
    resetsAt: '2026-03-31T00:00:00.000Z',
    raise: null,
    micros: 1_999_999,
    trippedAt: null,
  };

  const held = {
    day: count,
    month: { ...count, start: '2026-03-01', resetsAt: '2026-04-01T00:00:00.000Z' },
  };

  writeFileSync(
    ctx.store,
    JSON.stringify({
      version: 4,
      providers: { anthropic: held },
      routes: { preview: held },
      sandboxes: {},
    }),
  );

  await ctx.post();

  const restarted = ctx.open();
  const get = () => restarted.answer(new Request('http://localhost/preview/v1/models'));

  const day = await get();

  expect(day.status).toBe(403);

  const dayBody = await day.json();

  expect(dayBody).toMatchObject({
    error: {
      type: 'limit_reached',
      counter: 'provider_day',
      provider: 'anthropic',
      route: 'preview',
    },
  });

  ctx.setTime('2026-03-31T00:00:00Z');

  const month = await get();
  const monthBody = await month.json();

  expect(monthBody).toMatchObject({ error: { counter: 'provider_month' } });

  ctx.setTime('2026-04-01T00:00:00Z');

  const reset = await get();

  expect(reset.status).toBe(200);
});

test('it refuses a damaged store without replacing it', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.store, '{}');

  const unavailable = await ctx.post();

  expect(unavailable.status).toBe(503);
  expect(ctx.open).toThrow();
  expect(readFileSync(ctx.store, 'utf8')).toBe('{}');
});

test('it refuses further calls if neither the charge nor the lost mark can be written', async () => {
  const ctx = setupTest();
  const original = readFileSync(ctx.store);

  ctx.setReply(() => {
    writeFileSync(ctx.store, '{}');

    return Response.json({ usage: { input_tokens: 10, output_tokens: 1 } });
  });

  await ctx.post();

  writeFileSync(ctx.store, original);

  const refused = await ctx.post();

  expect(refused.status).toBe(503);
  expect(ctx.calls).toHaveLength(1);
});

test('it estimates a truncated compressed body even if the readable prefix holds usage', async () => {
  const ctx = setupTest();
  const compressed = Bun.gzipSync(JSON.stringify({ usage: { input_tokens: 1, output_tokens: 1 } }));

  ctx.setReply(
    () => new Response(compressed.slice(0, -6), { headers: { 'content-encoding': 'gzip' } }),
  );

  const response = await ctx.post();

  expect(response.status).toBe(502);
  expect(ctx.read().providers.anthropic.day.micros).toBe(ctx.body.length + 4096 + 50);
});

test('it forwards token counts and passes a provider refusal back without charging', async () => {
  const ctx = setupTest();

  ctx.setReply(() => Response.json({ input_tokens: 25 }));

  await ctx.post(ctx.body, '/preview/v1/messages/count_tokens');

  ctx.setReply(() => new Response('busy', { status: 429 }));

  const response = await ctx.post();

  expect(response.status).toBe(429);

  const text = await response.text();

  expect(text).toBe('busy');
  expect(ctx.calls[0]).toBe('https://api.anthropic.com/v1/messages/count_tokens');
  expect(ctx.read().providers.anthropic.month.micros).toBe(0);
});

test('it uses the byte bound when a stream breaks before its first event', async () => {
  const ctx = setupTest();

  ctx.setReply(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new Error('cut'));
          },
        }),
        { headers: ctx.headers },
      ),
  );

  const response = await ctx.post();

  await expect(response.text()).rejects.toThrow('cut');

  expect(ctx.read().providers.anthropic.day.micros).toBe(ctx.body.length + 4096 + 50);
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
  const ctx = setupTest();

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

  await ctx.post();

  expect(ctx.read().providers.anthropic.day.micros).toBe(entry.micros);
});

test.each([
  { input_tokens: -1 },
  { output_tokens: '3' },
  { cache_read_input_tokens: 0.5 },
  { cache_creation: [] },
  { cache_creation: { ephemeral_1h_input_tokens: -1 } },
  { cache_creation_input_tokens: Number.MAX_SAFE_INTEGER + 1 },
])('it estimates the entire reply for malformed usage, case %#', async (fields) => {
  const ctx = setupTest();

  ctx.setReply(() => Response.json({ usage: { input_tokens: 100, output_tokens: 3, ...fields } }));

  await ctx.post();

  expect(ctx.read().providers.anthropic.day.micros).toBe(ctx.body.length + 4096 + 50);
});

test('it keeps input counts across null deltas and charges a cut stream at the output bound', async () => {
  const ctx = setupTest();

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

  ctx.setReply(() => new Response(text, { headers: ctx.headers }));

  const cut = await ctx.post();

  await cut.text();

  expect(ctx.read().providers.anthropic.month.micros).toBe(50_552);

  ctx.setReply(() => new Response(text + ctx.stop, { headers: ctx.headers }));

  const whole = await ctx.post();

  await whole.text();

  expect(ctx.read().providers.anthropic.month.micros).toBe(50_552 + 50_522);
});

test('it preserves a released counter above the limit and its original trip time on restart', async () => {
  const ctx = setupTest();
  const trippedAt = '2026-03-30T10:00:00.000Z';

  const day = {
    start: '2026-03-30',
    resetsAt: '2026-03-31T00:00:00.000Z',
    micros: 2_000_001,
    raise: null,
    trippedAt,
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
    new Request('http://localhost/preview/v1/messages', { method: 'POST', body: ctx.body }),
  );

  expect(response.status).toBe(403);
  expect(ctx.calls).toStrictEqual([]);
  expect(ctx.read()).toStrictEqual(stored);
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
  expect(() => parseConfig(settings.replace('api.anthropic.com', 'example.invalid'))).toThrow();
});
