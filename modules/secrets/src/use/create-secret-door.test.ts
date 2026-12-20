import { expect, test } from 'bun:test';
import { manualClock } from '@heynixie/kernel/test-utils';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { parseSecretRef } from '../stored/secrets-for.ts';
import type { HttpSend } from '../types.ts';
import { createSecretDoor } from './create-secret-door.ts';
import type { SecretSocket, SecretUse } from './types.ts';

function setupTest() {
  const door = createSecretDoor({
    clock: manualClock(0),
    scrub: createSecretScrub(),
    network: { fetch: () => Promise.reject(new Error('the test renews nothing')) },
  });

  const use: SecretUse = {
    ref: parseSecretRef('garden/token/1'),
    source: { read: () => Promise.resolve({ kind: 'present', value: 'garden-secret-value' }) },
    binding: {
      origins: ['https://model.test'],
      methods: ['GET'],
      placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    },
  };

  return {
    fetch: (send: HttpSend) => door.fetch(use, 'https://model.test/v1', {}, send),
    connect: (socket: SecretSocket) =>
      door.connect(
        use,
        'wss://model.test/live',
        { headers: new Headers(), signal: new AbortController().signal },
        () => Promise.resolve(socket),
      ),
  };
}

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
