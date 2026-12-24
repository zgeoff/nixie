import { expect, test } from 'bun:test';
import type { NetworkSocket } from '@heynixie/kernel';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import type { Placement } from '../types.ts';
import { createRequestsInFlight } from './create-requests-in-flight.ts';
import { openSecretSocket } from './open-secret-socket.ts';
import { pickUseBinding } from './pick-use-binding.ts';
import { toWebSites } from './to-web-sites.ts';

function setupTest(socket: NetworkSocket | Error) {
  const requests = createRequestsInFlight();
  const addresses: string[] = [];

  return {
    requests,
    addresses,
    open: (placement: Placement, origin = 'wss://speech.test', mayGoPlain = false) =>
      openSecretSocket(
        {
          scrub: createSecretScrub(),
          headers: new Headers(),
          request: requests.start('speech'),
          source: { read: () => Promise.resolve({ kind: 'present', value: 'socket-chard-7' }) },
          pickBinding: (outgoing) =>
            pickUseBinding(
              { sites: toWebSites({ origins: [origin], methods: ['GET'], placement }) },
              { mayGoPlain },
              outgoing,
            ),
          out: {
            connect: (url) => {
              addresses.push(url);

              return socket instanceof Error ? Promise.reject(socket) : Promise.resolve(socket);
            },
          },
        },
        `${origin.replace(/^http/u, 'ws')}/live`,
      ),
  };
}

test('it scrubs the secret from the error of a service that refuses the connection', async () => {
  const ctx = setupTest(new Error('refused: Bearer socket-chard-7'));
  const opened = ctx.open({ kind: 'header', header: 'authorization', scheme: 'bearer' });

  await expect(opened).rejects.toThrow('refused: Bearer [secret removed]');
});

test('it scrubs the secret from each message, and from an error while it reads them', async () => {
  let closes = 0;

  const ctx = setupTest({
    send: () => {},
    close: () => {
      closes += 1;
    },
    messages: {
      [Symbol.asyncIterator]: () => {
        let count = 0;

        return {
          next: () => {
            count += 1;

            return count === 1
              ? Promise.resolve({ done: false, value: 'you sent socket-chard-7' })
              : Promise.reject(new Error('lost socket-chard-7'));
          },
        };
      },
    },
    [Symbol.asyncDispose]: () => Promise.resolve(),
  });

  const socket = await ctx.open({ kind: 'header', header: 'authorization', scheme: 'bearer' });

  const messages = socket.messages[Symbol.asyncIterator]();

  const first = await messages.next();

  const firstMessage: unknown = first.value;
  const second = messages.next();

  await expect(second).rejects.toThrow('lost [secret removed]');

  expect({ first: firstMessage, closes }).toStrictEqual({
    first: 'you sent [secret removed]',
    closes: 1,
  });
});

test('it gives and sends nothing more once the secret is withdrawn', async () => {
  const sent: string[] = [];

  const ctx = setupTest({
    send: (text) => {
      sent.push(String(text));
    },
    close: () => {},
    messages: {
      [Symbol.asyncIterator]: () => ({
        next: () => Promise.resolve({ done: false, value: 'still talking' }),
      }),
    },
    [Symbol.asyncDispose]: () => Promise.resolve(),
  });

  const socket = await ctx.open({ kind: 'header', header: 'authorization', scheme: 'bearer' });

  ctx.requests.cut('speech');

  const next = socket.messages[Symbol.asyncIterator]().next();

  await expect(next).rejects.toThrow('nixie may no longer use this secret');

  expect(() => {
    socket.send('hello');
  }).toThrow('nixie may no longer use this secret');

  expect(sent).toStrictEqual([]);
});

test('it puts a secret that belongs in the address into the address', async () => {
  const ctx = setupTest(new Error('closed'));
  const opened = ctx.open({ kind: 'query', name: 'key' });

  await expect(opened).rejects.toThrow('closed');

  expect(ctx.addresses).toStrictEqual(['wss://speech.test/live?key=socket-chard-7']);
});

test('it opens a socket for a secret whose site is written as https', async () => {
  const ctx = setupTest(new Error('closed'));
  const opened = ctx.open({ kind: 'query', name: 'key' }, 'https://speech.test');

  await expect(opened).rejects.toThrow('closed');

  expect(ctx.addresses).toStrictEqual(['wss://speech.test/live?key=socket-chard-7']);
});

test('it scrubs the secret from a message of bytes', async () => {
  const ctx = setupTest({
    send: () => {},
    close: () => {},
    messages: {
      [Symbol.asyncIterator]: () => ({
        next: () => Promise.resolve({ done: false, value: Buffer.from('you sent socket-chard-7') }),
      }),
    },
    [Symbol.asyncDispose]: () => Promise.resolve(),
  });

  const socket = await ctx.open({ kind: 'header', header: 'authorization', scheme: 'bearer' });
  const heard = await socket.messages[Symbol.asyncIterator]().next();

  const message: unknown = heard.value;

  expect(message).toStrictEqual(Buffer.from('you sent [secret removed]'));
});

test('it takes a secret over a plain socket only where the network says that it may', async () => {
  const ctx = setupTest(new Error('closed'));
  const placement: Placement = { kind: 'query', name: 'key' };
  const refused = ctx.open(placement, 'http://speech.test');
  const opened = ctx.open(placement, 'http://speech.test', true);

  await expect(refused).rejects.toThrow('a secret goes over plain http only');
  await expect(opened).rejects.toThrow('closed');

  expect(ctx.addresses).toStrictEqual(['ws://speech.test/live?key=socket-chard-7']);
});
