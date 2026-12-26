import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { buildRecordedSend } from '../test-utils/build-recorded-send.ts';
import type { Binding, SecretRead } from '../types.ts';
import { makeBoundFetch } from './make-bound-fetch.ts';
import { pickBinding } from './pick-binding.ts';

function setupTest(answers: readonly Response[], binding?: Binding) {
  const held: { read: SecretRead; reads: number } = {
    read: { kind: 'present', value: 'garden-secret-value' },
    reads: 0,
  };

  const recorded = buildRecordedSend(answers);
  const scrub = createSecretScrub();

  const bound: Binding = binding ?? {
    origins: ['https://model.test'],
    paths: ['/v1'],
    methods: ['POST'],
    placement: { kind: 'stand-in', header: 'x-api-key', standIn: 'nixie-stand-in' },
  };

  const boundFetch = makeBoundFetch({
    pickBinding: (request) => pickBinding(bound, request),
    source: {
      read: () => {
        held.reads += 1;

        return Promise.resolve(held.read);
      },
    },
    send: recorded.send,
    scrub,
  });

  return { held, recorded, scrub, boundFetch };
}

test.each([
  {
    name: 'an API key',
    header: 'x-api-key',
    scheme: {},
    carried: 'nixie-stand-in',
    expected: 'garden-secret-value',
  },
  {
    name: 'a plan token',
    header: 'authorization',
    scheme: { scheme: 'bearer' as const },
    carried: `Bearer sk-ant-oat-nixie-stand-in`,
    expected: 'Bearer garden-secret-value',
  },
  {
    name: 'a bearer key',
    header: 'authorization',
    scheme: { scheme: 'bearer' as const },
    carried: `Bearer nixie-stand-in`,
    expected: 'Bearer garden-secret-value',
  },
])('it swaps the stand-in of $name for the secret in $header', async (row) => {
  const ctx = setupTest([new Response('{}')], {
    origins: ['https://model.test'],
    paths: ['/v1'],
    methods: ['POST'],
    placement: { kind: 'stand-in', header: row.header, standIn: 'nixie-stand-in', ...row.scheme },
  });

  await ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { [row.header]: row.carried },
    body: '{}',
  });

  expect(ctx.recorded.requests).toStrictEqual([
    {
      url: 'https://model.test/v1/messages',
      method: 'POST',
      headers: { [row.header]: row.expected },
      redirect: 'manual',
      body: '{}',
    },
  ]);
});

test.each([
  'https://elsewhere.test/v1/messages',
  'https://model.test/v2/messages',
  'https://model.test/v10/messages',
  'http://model.test/v1/messages',
])('it refuses to send to %s, outside the binding, and reads no secret', async (url) => {
  const ctx = setupTest([new Response('{}')]);

  const error = await ctx
    .boundFetch(url, { method: 'POST', headers: { 'x-api-key': 'nixie-stand-in' } })
    .catch((error_: unknown) => error_);

  expect({
    error,
    requests: ctx.recorded.requests.length,
    reads: ctx.held.reads,
  }).toStrictEqual({
    error: expect.objectContaining({
      name: 'SecretRefusedError',
      message: expect.stringContaining("outside the binding's origins and paths"),
    }),
    requests: 0,
    reads: 0,
  });
});

test('it refuses a request whose header carries no stand-in, so the secret goes nowhere else', async () => {
  const ctx = setupTest([new Response('{}')]);

  const sent = ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-other': 'nixie-stand-in' },
  });

  const error = await sent.catch(String);

  expect({ error, requests: ctx.recorded.requests.length }).toStrictEqual({
    error:
      'SecretRefusedError: the bound fetch refused a request with no stand-in in its x-api-key header',
    requests: 0,
  });
});

test('it hands a redirect back without following it', async () => {
  const ctx = setupTest([
    new Response(null, { status: 302, headers: { location: 'https://elsewhere.test/catch' } }),
  ]);

  const reply = await ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  expect({
    status: reply.status,
    location: reply.headers.get('location'),
    requests: ctx.recorded.requests.length,
  }).toStrictEqual({ status: 302, location: 'https://elsewhere.test/catch', requests: 1 });
});

test('it reads the secret at each request, so a rotated value takes effect', async () => {
  const ctx = setupTest([new Response('{}'), new Response('{}')]);
  const init = { method: 'POST', headers: { 'x-api-key': 'nixie-stand-in' } };

  await ctx.boundFetch('https://model.test/v1/messages', init);

  ctx.held.read = { kind: 'present', value: 'rotated-secret-value' };

  await ctx.boundFetch('https://model.test/v1/messages', init);

  expect(ctx.recorded.requests.map((request) => request.headers['x-api-key'])).toStrictEqual([
    'garden-secret-value',
    'rotated-secret-value',
  ]);
});

test('it sends nothing when the secret is missing', async () => {
  const ctx = setupTest([new Response('{}')]);

  ctx.held.read = { kind: 'missing' };

  const sent = ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  const error = await sent.catch(String);

  expect({ error, requests: ctx.recorded.requests.length }).toStrictEqual({
    error: 'SecretRefusedError: the bound fetch has no secret to send, so it sent nothing',
    requests: 0,
  });
});

test('it scrubs the secret from the reply status, headers and body', async () => {
  const ctx = setupTest([
    new Response('{"echo":"garden-secret-value","b64":"Z2FyZGVuLXNlY3JldC12YWx1ZQ=="}', {
      status: 401,
      statusText: 'bad key garden-secret-value',
      headers: {
        'x-echo': 'key=garden%2Dsecret%2Dvalue',
        'x-garden-secret-value': 'named',
        'content-type': 'application/json',
      },
    }),
  ]);

  const reply = await ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  expect({
    status: reply.status,
    statusText: reply.statusText,
    headers: Object.fromEntries(reply.headers),
    body: await reply.text(),
  }).toStrictEqual({
    status: 401,
    statusText: 'bad key [secret removed]',
    headers: { 'x-echo': 'key=[secret removed]', 'content-type': 'application/json' },
    body: '{"echo":"[secret removed]","b64":"[secret removed]=="}',
  });
});

test('it scrubs a secret with a letter outside ASCII from a reply header', async () => {
  // a header reads each byte of its text as one character
  const echoed = Buffer.from('grün-garden-key').toString('latin1');

  const ctx = setupTest([new Response('ok', { headers: { 'x-echo': echoed } })], {
    origins: ['https://seeds.test'],
    methods: ['GET'],
    placement: { kind: 'basic', user: 'mia' },
  });

  ctx.held.read = { kind: 'present', value: 'grün-garden-key' };

  const reply = await ctx.boundFetch('https://seeds.test/packets');

  expect(reply.headers.get('x-echo')).toBe('[secret removed]');
});

test.each([
  { name: 'as text', echoed: 'grün-garden-key' },
  {
    name: 'with each byte as one character',
    echoed: Buffer.from('grün-garden-key').toString('latin1'),
  },
])('it scrubs a secret with a letter outside ASCII from the reply status, $name', async (row) => {
  const ctx = setupTest([new Response('ok', { statusText: row.echoed })], {
    origins: ['https://seeds.test'],
    methods: ['GET'],
    placement: { kind: 'basic', user: 'mia' },
  });

  ctx.held.read = { kind: 'present', value: 'grün-garden-key' };

  const reply = await ctx.boundFetch('https://seeds.test/packets');

  expect(reply.statusText).toBe('[secret removed]');
});

test('it scrubs the secret from each event of a stream', async () => {
  const ctx = setupTest([
    new Response('event: a\ndata: garden-secret-value\n\nevent: b\ndata: plain\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    }),
  ]);

  const reply = await ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  const text = await reply.text();

  expect(text).toBe('event: a\ndata: [secret removed]\n\nevent: b\ndata: plain\n\n');
});

test('it scrubs the secret from an error the send throws, and drops its cause', async () => {
  const boundFetch = makeBoundFetch({
    pickBinding: () => ({
      kind: 'fits',
      binding: {
        origins: ['https://model.test'],
        paths: ['/v1'],
        methods: ['POST'],
        placement: { kind: 'stand-in', header: 'x-api-key', standIn: 'nixie-stand-in' },
      },
    }),
    source: { read: () => Promise.resolve({ kind: 'present', value: 'garden-secret-value' }) },
    send: () =>
      Promise.reject(
        new Error('socket closed for garden-secret-value', { cause: 'garden-secret-value' }),
      ),
    scrub: createSecretScrub(),
  });

  const error = await boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  }).catch((error_: unknown) => error_);

  expect({ error, hasCause: error instanceof Error && 'cause' in error }).toStrictEqual({
    error: expect.objectContaining({
      name: 'Error',
      message: 'socket closed for [secret removed]',
    }),
    hasCause: false,
  });
});

test("it adds each value it reads to the host's scrub", async () => {
  const ctx = setupTest([new Response('{}')]);

  await ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  expect(ctx.scrub.scrubText('tool said garden-secret-value')).toBe('tool said [secret removed]');
});

test('it places the secret in a query parameter for a binding that says so', async () => {
  const ctx = setupTest([new Response('ok')], {
    origins: ['https://seeds.test'],
    methods: ['GET'],
    placement: { kind: 'query', name: 'key' },
  });

  await ctx.boundFetch('https://seeds.test/packets?bed=3');

  expect(ctx.recorded.requests[0]?.url).toBe(
    'https://seeds.test/packets?bed=3&key=garden-secret-value',
  );
});

test('it returns no body for a HEAD request', async () => {
  const ctx = setupTest([new Response(null, { status: 200, headers: { 'x-count': '3' } })], {
    origins: ['https://seeds.test'],
    methods: ['HEAD'],
    placement: { kind: 'header', header: 'x-seed-key' },
  });

  const reply = await ctx.boundFetch('https://seeds.test/packets', { method: 'HEAD' });

  expect({
    status: reply.status,
    body: reply.body,
    count: reply.headers.get('x-count'),
  }).toStrictEqual({
    status: 200,
    body: null,
    count: '3',
  });
});

test('it keeps the refusal class for a refusal, with no value in it', async () => {
  const ctx = setupTest([]);

  const sent = ctx.boundFetch('https://model.test/v1/messages', {
    method: 'GET',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  await expect(sent).rejects.toBeInstanceOf(SecretRefusedError);
});

test('it scrubs a secret from an error that quotes a header, with each byte as one character', async () => {
  const quoted = Buffer.from('grün-garden-key').toString('latin1');

  const failing = new ReadableStream({ pull: () => Promise.reject(new Error(`bad ${quoted}`)) });

  const ctx = setupTest([new Response(failing)], {
    origins: ['https://seeds.test'],
    methods: ['GET'],
    placement: { kind: 'basic', user: 'mia' },
  });

  ctx.held.read = { kind: 'present', value: 'grün-garden-key' };

  const reply = await ctx.boundFetch('https://seeds.test/packets');

  await expect(reply.text()).rejects.toThrowWithMessage(Error, 'bad [secret removed]');
});

test('it scrubs the secret from an error the reply body fails with', async () => {
  const ctx = setupTest([
    new Response(
      new ReadableStream<Uint8Array>({
        start: (controller) => {
          controller.error(new Error('the host dropped garden-secret-value'));
        },
      }),
    ),
  ]);

  const reply = await ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  const reading = reply.text();

  await expect(reading).rejects.toThrowWithMessage(Error, 'the host dropped [secret removed]');
});

test('it scrubs the secret from an error an event stream fails with after the reply returned', async () => {
  const source = Promise.withResolvers<ReadableStreamDefaultController<Uint8Array>>();

  const ctx = setupTest([
    new Response(
      new ReadableStream<Uint8Array>({
        start: (controller) => {
          source.resolve(controller);
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    ),
  ]);

  const reply = await ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  const controller = await source.promise;

  const reading = reply.text();

  controller.enqueue(new TextEncoder().encode('data: plain\n\n'));
  controller.error(new Error('the host dropped garden-secret-value'));

  await expect(reading).rejects.toThrowWithMessage(Error, 'the host dropped [secret removed]');
});

test('it scrubs the secret from the error a failed event stream gives a caller that cancels it', async () => {
  const ctx = setupTest([
    new Response(
      new ReadableStream<Uint8Array>({
        start: (controller) => {
          controller.error(new Error('the host dropped garden-secret-value'));
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    ),
  ]);

  const reply = await ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  const cancelling = reply.body?.cancel();

  await expect(cancelling).rejects.toThrowWithMessage(Error, 'the host dropped [secret removed]');
});

test('it cancels the host stream when the caller cancels the reply', async () => {
  const cancelled: unknown[] = [];

  const ctx = setupTest([
    new Response(
      new ReadableStream<Uint8Array>({
        cancel: (reason) => {
          cancelled.push(reason);
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    ),
  ]);

  const reply = await ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  await reply.body?.cancel('the reader left');

  expect(cancelled).toStrictEqual(['the reader left']);
});

test('it passes each scrubbed event on before the next one arrives', async () => {
  const encoder = new TextEncoder();

  const source = Promise.withResolvers<ReadableStreamDefaultController<Uint8Array>>();

  const ctx = setupTest([
    new Response(
      new ReadableStream<Uint8Array>({
        start: (controller) => {
          source.resolve(controller);
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    ),
  ]);

  const reply = await ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  const controller = await source.promise;

  const reader = reply.body?.getReader();

  controller.enqueue(encoder.encode('data: garden-secret-value\n\n'));

  const first = await reader?.read();

  const chunk: unknown = first?.value;

  controller.close();

  invariant(chunk instanceof Uint8Array, 'the stream passed on a chunk');

  expect(new TextDecoder().decode(chunk)).toBe('data: [secret removed]\n\n');
});

test('it scrubs a secret that arrives split across two chunks of a stream', async () => {
  const encoder = new TextEncoder();

  const ctx = setupTest([
    new Response(
      new ReadableStream<Uint8Array>({
        start: (controller) => {
          controller.enqueue(encoder.encode('data: garden-sec'));
          controller.enqueue(encoder.encode('ret-value\n\n'));
          controller.close();
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    ),
  ]);

  const reply = await ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  const text = await reply.text();

  expect(text).toBe('data: [secret removed]\n\n');
});

test('it scrubs a secret of 4 characters from the reply to its own request', async () => {
  const ctx = setupTest([new Response('bad key pea7')]);

  ctx.held.read = { kind: 'present', value: 'pea7' };

  const reply = await ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  const text = await reply.text();

  expect(text).toBe('bad key [secret removed]');
});

test('it sends a refused request once alone when nothing renews its secret', async () => {
  const ctx = setupTest([new Response('denied', { status: 401 }), new Response('{}')]);

  const reply = await ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  expect({ status: reply.status, requests: ctx.recorded.requests.length }).toStrictEqual({
    status: 401,
    requests: 1,
  });
});

test('it says why it has no secret to send', async () => {
  const ctx = setupTest([]);

  ctx.held.read = { kind: 'missing' };

  const sent = ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
  });

  await expect(sent).rejects.toMatchObject({ why: 'missing', canClear: false });
});

test('it stops waiting for a body that never ends once its caller stops', async () => {
  const ctx = setupTest([]);

  const caller = new AbortController();

  const sending = ctx.boundFetch('https://model.test/v1/letters', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
    body: new ReadableStream({ start: () => {} }),
    signal: caller.signal,
  });

  caller.abort(new Error('the caller stopped'));

  await expect(sending).rejects.toThrow('the caller stopped');
});

test('it reads the secret once the body has arrived, so a secret forgotten before that is never sent', async () => {
  const ctx = setupTest([new Response('{}')]);

  const body = new TransformStream<Uint8Array, Uint8Array>();

  const sending = ctx.boundFetch('https://model.test/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': 'nixie-stand-in' },
    body: body.readable,
  });

  ctx.held.read = { kind: 'missing' };

  await body.writable.close();

  await expect(sending).rejects.toThrow('no secret to send');

  expect(ctx.recorded.requests).toStrictEqual([]);
});
