import { expect, onTestFinished, test } from 'bun:test';
import { createServer } from 'node:http';
import { z } from 'zod';
import { AddressRefusedError, openNetwork } from './open-network.ts';

// Serves on one loopback address, and records the host each request named.
async function setupTest(answers: readonly (readonly string[])[]) {
  const reached: string[] = [];
  const left = [...answers];
  const lookups: string[] = [];

  const server = createServer((request, response) => {
    reached.push(`${request.headers.host ?? ''}${request.url ?? ''}`);
    response.end('the shed');
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  onTestFinished(() => {
    server.close();
  });

  const address = server.address();
  const port = z.object({ port: z.number() }).parse(address).port;

  const network = openNetwork({
    deniedRanges: ['198.41.0.0/24'],
    resolveHost: (host) => {
      lookups.push(host);

      return Promise.resolve(left.shift() ?? []);
    },
  });

  // Echoes each message, and drops the line when told to.
  const line = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request, bun) => {
      reached.push(
        `${request.headers.get('host') ?? ''} ${request.headers.get('authorization') ?? ''}`,
      );

      return bun.upgrade(request) ? undefined : new Response('no');
    },
    websocket: {
      message: (socket, message) => {
        if (message === 'bytes') {
          socket.sendBinary(new Uint8Array([1]));
        } else if (message === 'drop') {
          socket.close();
        } else {
          socket.send(`heard ${String(message)}`);
        }
      },
    },
  });

  onTestFinished(() => line.stop(true));

  return {
    network,
    reached,
    lookups,
    url: `http://shed.test:${String(port)}/tools`,
    port,
    lineURL: `ws://shed.test:${String(line.port)}/talk`,
    linePort: line.port,
  };
}

test('it connects to the address it checked when a second lookup would answer another', async () => {
  const ctx = await setupTest([['127.0.0.1'], ['10.0.0.7']]);

  const fetchShed = ctx.network.allowing(() => Promise.resolve('127.0.0.1/32')).fetch;

  const reply = await fetchShed(ctx.url, {});
  const text = await reply.text();

  expect(text).toBe('the shed');
  expect(ctx.lookups).toStrictEqual(['shed.test']);
  expect(ctx.reached).toStrictEqual([`shed.test:${String(ctx.port)}/tools`]);
});

test.each([
  { name: 'loopback', addresses: ['127.0.0.1'] },
  { name: 'a home network', addresses: ['192.168.1.4'] },
  { name: 'a cloud metadata service', addresses: ['169.254.169.254'] },
  { name: 'a public address beside a private one', addresses: ['93.184.216.34', '127.0.0.1'] },
  { name: 'loopback written as IPv6', addresses: ['::ffff:127.0.0.1'] },
  { name: 'a range the host denies', addresses: ['198.41.0.9'] },
  { name: 'nothing', addresses: [] },
])('it refuses a host that resolves to $name, and connects to nothing', async (row) => {
  const ctx = await setupTest([row.addresses]);

  const sent = ctx.network.fetch(ctx.url, {});

  await Promise.allSettled([sent]);

  expect(sent).rejects.toThrow(AddressRefusedError);
  expect(ctx.reached).toStrictEqual([]);
});

test('it refuses a host the user named once it resolves outside its range', async () => {
  const ctx = await setupTest([['127.0.0.1']]);

  const sent = ctx.network.allowing(() => Promise.resolve('10.0.0.0/24')).fetch(ctx.url, {});

  await Promise.allSettled([sent]);

  expect(sent).rejects.toThrow(AddressRefusedError);
  expect(ctx.reached).toStrictEqual([]);
});

test('it sends nothing when it is cut while the host resolves', async () => {
  const ctx = await setupTest([['127.0.0.1']]);

  const controller = new AbortController();

  const sent = ctx.network
    .allowing(() => {
      controller.abort(new Error('the account was disconnected'));

      return Promise.resolve('127.0.0.1/32');
    })
    .fetch(ctx.url, { signal: controller.signal });

  await Promise.allSettled([sent]);

  expect(sent).rejects.toThrow('the account was disconnected');
  expect(ctx.reached).toStrictEqual([]);
});

test('it opens a socket to the address it checked, under the name of the host', async () => {
  const ctx = await setupTest([['127.0.0.1'], ['10.0.0.7']]);

  const controller = new AbortController();

  const socket = await ctx.network
    .allowing(() => Promise.resolve('127.0.0.1/32'))
    .connect(ctx.lineURL, {
      headers: new Headers({ authorization: 'Bearer turnip' }),
      signal: controller.signal,
    });

  socket.send('one');
  socket.send('two');
  socket.send('drop');

  const heard = await Array.fromAsync(socket.messages);

  expect({ heard, lookups: ctx.lookups, reached: ctx.reached }).toStrictEqual({
    heard: ['heard one', 'heard two'],
    lookups: ['shed.test'],
    reached: [`shed.test:${String(ctx.linePort)} Bearer turnip`],
  });
});

test.each([
  ['a private address', ['192.168.1.4']],
  ['a public address beside a private one', ['93.184.216.34', '127.0.0.1']],
  ['nothing', []],
])('it opens no socket to a host that resolves to %s', async (_name, addresses) => {
  const ctx = await setupTest([addresses]);

  const opening = ctx.network.connect(ctx.lineURL, {
    headers: new Headers(),
    signal: new AbortController().signal,
  });

  await expect(opening).rejects.toThrow(AddressRefusedError);

  expect(ctx.reached).toStrictEqual([]);
});

test('it closes a socket that is cut, and ends its messages with the reason', async () => {
  const ctx = await setupTest([['127.0.0.1']]);

  const controller = new AbortController();

  const socket = await ctx.network
    .allowing(() => Promise.resolve('127.0.0.1/32'))
    .connect(ctx.lineURL, { headers: new Headers(), signal: controller.signal });

  const reading = Array.fromAsync(socket.messages);

  controller.abort(new Error('the sign-in ended'));

  await expect(reading).rejects.toThrow('the sign-in ended');

  expect(() => {
    socket.send('late');
  }).toThrow('the sign-in ended');
});
