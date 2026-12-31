import { expect, test } from 'bun:test';
import type { NetworkSocket } from '@heynixie/kernel';
import { manualClock } from '@heynixie/kernel/test-utils';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { parseSecretRef } from '../stored/secrets-for.ts';
import type { HttpSend } from '../types.ts';
import { createSecretDoor } from './create-secret-door.ts';
import type { HeldUse, SecretUse } from './types.ts';

function setupTest() {
  // every request that left, by the door's own send or by a caller's
  const sent: { readonly url: string; readonly auth: string | null; readonly body: string }[] = [];

  const record: HttpSend = async (url, init) => {
    const request = new Request(url, init);

    sent.push({ url, auth: request.headers.get('authorization'), body: await request.text() });

    return new Response('');
  };

  const door = createSecretDoor({
    clock: manualClock(0),
    scrub: createSecretScrub(),
    openSealed: () => Promise.resolve(new Map()),
  });

  const work = { mayGoPlain: false, signal: new AbortController().signal };

  const use: SecretUse = {
    ref: parseSecretRef('garden/token/1'),
    source: { read: () => Promise.resolve({ kind: 'present', value: 'garden-secret-value' }) },
    sites: {
      origins: ['https://model.test'],
      methods: ['GET'],
      placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    },
  };

  const held: HeldUse = { ref: use.ref, readUse: () => Promise.resolve(use) };

  const connectTo = (url: string, socket: NetworkSocket | Error) =>
    door.connect(
      held,
      url,
      {},
      {
        ...work,
        connect: () => (socket instanceof Error ? Promise.reject(socket) : Promise.resolve(socket)),
      },
    );

  return {
    sent,
    cut: () => {
      door.cut(use.ref);
    },
    fetch: (send: HttpSend) => door.fetch(held, 'https://model.test/v1', {}, { ...work, send }),
    readReply: (url: string, init: RequestInit = {}, answer = new Response('')) =>
      door.fetch(held, url, init, {
        ...work,
        send: async (target, given) => {
          await record(target, given);

          return answer;
        },
      }),
    connect: (socket: NetworkSocket) => connectTo('wss://model.test/live', socket),
    connectTo,
    revoke: () =>
      door.revoke(
        {
          ...use,
          grant: {
            tokenURL: 'https://model.test/token',
            revokeURL: 'https://model.test/revoke',
            origins: ['https://model.test'],
            clientID: 'nixie-garden',
            clientSecret: {
              read: () => Promise.resolve({ kind: 'present', value: 'client-secret-marrow' }),
            },
            openNetwork: () =>
              Promise.resolve({
                network: {
                  fetch: (url, init = {}) => record(url, init),
                  connect: () => Promise.reject(new Error('a provider has no socket')),
                },
                refused: [],
                close: () => {},
              }),
            readIsShared: () => Promise.resolve(false),
            noteFailing: () => Promise.resolve(),
            slot: {
              read: () => Promise.resolve({ kind: 'missing' }),
              write: () => Promise.resolve('saved'),
              mark: () => Promise.resolve(true),
            },
          },
        },
        {
          read: () =>
            Promise.resolve({ kind: 'present', value: 'refresh-onion-1', isUnsure: false }),
        },
        new AbortController().signal,
      ),
  };
}

test('it says that something may have changed when a secret is removed after its request left', async () => {
  const ctx = setupTest();

  const reply = ctx.fetch(async (_url, init) => {
    ctx.cut();

    await Promise.resolve();

    init.signal?.throwIfAborted();

    return new Response('the cut came too late');
  });

  await expect(reply).rejects.toMatchObject({
    message: 'nixie may no longer use this secret',
    changed: 'unknown',
  });
});

test('it says that nothing changed when a secret is removed before its request leaves', async () => {
  const ctx = setupTest();
  const reply = ctx.readReply('https://model.test/v1');

  ctx.cut();

  await expect(reply).rejects.toMatchObject({
    message: 'nixie may no longer use this secret',
    changed: 'nothing',
  });
});

// Each form a reply can carry the secret back in, read the way a feature reads it.
test.each([
  {
    form: 'the body',
    read: async (ctx: ReturnType<typeof setupTest>) => {
      const reply = await ctx.fetch(() =>
        Promise.resolve(new Response('echo garden-secret-value')),
      );

      return reply.text();
    },
    expected: 'echo [secret removed]',
  },
  {
    form: 'a header name',
    read: async (ctx: ReturnType<typeof setupTest>) => {
      const reply = await ctx.fetch(() =>
        Promise.resolve(new Response('', { headers: { 'x-garden-secret-value': 'named' } })),
      );

      return JSON.stringify([...reply.headers.keys()].filter((name) => name.startsWith('x-')));
    },
    expected: '[]',
  },
  {
    form: 'a header value',
    read: async (ctx: ReturnType<typeof setupTest>) => {
      const reply = await ctx.fetch(() =>
        Promise.resolve(new Response('', { headers: { 'x-echo': 'Bearer garden-secret-value' } })),
      );

      return reply.headers.get('x-echo') ?? '';
    },
    expected: 'Bearer [secret removed]',
  },
  {
    form: 'the status text',
    read: async (ctx: ReturnType<typeof setupTest>) => {
      const reply = await ctx.fetch(() =>
        Promise.resolve(new Response('', { status: 401, statusText: 'bad garden-secret-value' })),
      );

      return reply.statusText;
    },
    expected: 'bad [secret removed]',
  },
  {
    form: 'an event stream split across chunks',
    read: async (ctx: ReturnType<typeof setupTest>) => {
      const stream = new ReadableStream<Uint8Array>({
        start: (controller) => {
          controller.enqueue(Buffer.from('data: garden-sec'));
          controller.enqueue(Buffer.from('ret-value\n\n'));
          controller.close();
        },
      });

      const reply = await ctx.fetch(() =>
        Promise.resolve(new Response(stream, { headers: { 'content-type': 'text/event-stream' } })),
      );

      return reply.text();
    },
    expected: 'data: [secret removed]\n\n',
  },
  {
    form: 'a socket message',
    read: async (ctx: ReturnType<typeof setupTest>) => {
      const socket = await ctx.connect({
        send: () => {},
        close: () => {},
        messages: {
          [Symbol.asyncIterator]: () => ({
            next: () => Promise.resolve({ done: false, value: 'heard garden-secret-value' }),
          }),
        },
        [Symbol.asyncDispose]: () => Promise.resolve(),
      });

      const message = await socket.messages[Symbol.asyncIterator]().next();

      return String(message.value);
    },
    expected: 'heard [secret removed]',
  },
  {
    form: 'an error',
    read: async (ctx: ReturnType<typeof setupTest>) => {
      const fetched = ctx.fetch(() => Promise.reject(new Error('reset after garden-secret-value')));

      const [settled] = await Promise.allSettled([fetched]);

      return settled.status === 'rejected' ? String(settled.reason) : 'no error';
    },
    expected: 'Error: reset after [secret removed]',
  },
])('it scrubs the secret from $form', async (row) => {
  const ctx = setupTest();

  const text = await row.read(ctx);

  expect(text).toBe(row.expected);
});

// Each row gives what the caller saw.
test.each([
  {
    title: 'refuses a request to an origin the caller did not pass, and sends nothing',
    read: (ctx: ReturnType<typeof setupTest>) => ctx.readReply('https://elsewhere.test/v1'),
    expected: new SecretRefusedError(
      "the bound fetch refused a request to https://elsewhere.test/v1, outside the binding's origins and paths",
      { code: 'OUTSIDE_SITES' },
    ),
    sends: 0,
  },
  {
    title: 'refuses http for a service that is not the deployment own',
    read: (ctx: ReturnType<typeof setupTest>) => ctx.readReply('http://model.test/v1'),
    expected: new SecretRefusedError(
      "the bound fetch refused a request to http://model.test/v1, outside the binding's origins and paths",
      { code: 'OUTSIDE_SITES' },
    ),
    sends: 0,
  },
  {
    title: 'refuses a request that sets the Authorization header',
    read: (ctx: ReturnType<typeof setupTest>) =>
      ctx.readReply('https://model.test/v1', { headers: { Authorization: 'x' } }),
    expected: new SecretRefusedError(
      'the bound fetch refused a request that sets the authorization header, which only nixie sets',
    ),
    sends: 0,
  },
  {
    title: 'refuses a request that sets the Cookie header',
    read: (ctx: ReturnType<typeof setupTest>) =>
      ctx.readReply('https://model.test/v1', { headers: { Cookie: 'x' } }),
    expected: new SecretRefusedError(
      'the bound fetch refused a request that sets the cookie header, which only nixie sets',
    ),
    sends: 0,
  },
  {
    title: 'refuses a URL that holds a user name or a password',
    read: (ctx: ReturnType<typeof setupTest>) => ctx.readReply('https://wren:pw@model.test/v1'),
    expected: new SecretRefusedError(
      'the bound fetch refused a request whose URL holds a user name or password',
    ),
    sends: 0,
  },
  {
    title: 'refuses a URL that is not wss',
    read: (ctx: ReturnType<typeof setupTest>) =>
      ctx.connectTo('ws://model.test/live', new Error('connected')),
    expected: expect.any(SecretRefusedError),
    sends: 0,
  },
  {
    title: 'refuses a URL that holds a user name',
    read: (ctx: ReturnType<typeof setupTest>) =>
      ctx.connectTo('wss://wren@model.test/live', new Error('connected')),
    expected: new SecretRefusedError(
      'the bound fetch refused a request whose URL holds a user name or password',
    ),
    sends: 0,
  },
  {
    title: 'refuses an origin the caller did not pass',
    read: (ctx: ReturnType<typeof setupTest>) =>
      ctx.connectTo('wss://elsewhere.test/live', new Error('connected')),
    expected: new SecretRefusedError(
      "the bound fetch refused a request to https://elsewhere.test/live, outside the binding's origins and paths",
      { code: 'OUTSIDE_SITES' },
    ),
    sends: 0,
  },
  {
    title: 'rejects an answer that is not an upgrade, with no key in the error',
    read: (ctx: ReturnType<typeof setupTest>) =>
      ctx.connectTo('wss://model.test/live', new Error('200 OK for Bearer garden-secret-value')),
    expected: expect.objectContaining({
      name: 'Error',
      message: '200 OK for Bearer [secret removed]',
    }),
    sends: 0,
  },
])('it $title', async (row) => {
  const ctx = setupTest();

  const [settled] = await Promise.allSettled([row.read(ctx)]);

  expect({ settled, sends: ctx.sent.length }).toStrictEqual({
    settled: { status: 'rejected', reason: row.expected },
    sends: row.sends,
  });
});

// The same for what reaches the caller or the provider when nixie lets a request go.
test.each([
  {
    title: 'hands back a redirect to an origin the caller did not pass, and does not follow it',
    read: async (ctx: ReturnType<typeof setupTest>) => {
      const reply = await ctx.readReply(
        'https://model.test/v1',
        {},
        new Response('', { status: 302, headers: { location: 'https://elsewhere.test/' } }),
      );

      return `${reply.status} ${reply.headers.get('location') ?? ''}`;
    },
    expected: '302 https://elsewhere.test/',
  },
  {
    title: 'removes a mixed-case value from the name of a response header',
    read: async (ctx: ReturnType<typeof setupTest>) => {
      const reply = await ctx.readReply(
        'https://model.test/v1',
        {},
        new Response('', { headers: { 'x-Garden-Secret-Value': 'named' } }),
      );

      return JSON.stringify([...reply.headers.keys()].filter((name) => name.startsWith('x-')));
    },
    expected: '[]',
  },
  {
    title: 'revokes the refresh token once with the client secret in the body and no header',
    read: async (ctx: ReturnType<typeof setupTest>) => {
      const told = await ctx.revoke();

      const body = ctx.sent.map((request) => new URLSearchParams(request.body));

      return JSON.stringify({
        told,
        sent: body.map((form) => [form.get('token'), form.get('client_secret')]),
        auth: ctx.sent.map((request) => request.auth),
      });
    },
    expected: JSON.stringify({
      told: 'ended',
      sent: [['refresh-onion-1', 'client-secret-marrow']],
      auth: [null],
    }),
  },
])('it $title', async (row) => {
  const ctx = setupTest();

  const seen = await row.read(ctx);

  expect({ seen, sends: ctx.sent.length }).toStrictEqual({ seen: row.expected, sends: 1 });
});
