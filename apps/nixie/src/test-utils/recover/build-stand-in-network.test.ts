import { expect, onTestFinished, test } from 'bun:test';
import { PlaceRefusedError } from '@heynixie/kernel';
import { createNetworkPass } from '@heynixie/kernel/test-utils';
import type { Network } from '@heynixie/network';
import { buildStandInNetwork } from './build-stand-in-network.ts';

function setupTest() {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) =>
      new URL(request.url).pathname === '/moved'
        ? Response.redirect('https://meadow.test/', 307)
        : new Response(
            `${request.method} ${new URL(request.url).pathname} ${await request.text()}`,
          ),
  });

  const sockets = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request, serving) =>
      serving.upgrade(request, {
        data: {
          path: new URL(request.url).pathname,
          key: request.headers.get('authorization') ?? '',
        },
      })
        ? undefined
        : new Response(null),
    websocket: {
      data: { path: '', key: '' },
      open: (socket) => {
        socket.send(`${socket.data.path} ${socket.data.key}`);
        socket.close();
      },
    },
  });

  onTestFinished(() => sockets.stop(true));
  onTestFinished(() => server.stop(true));

  const given: Network = {
    localOrigins: new Set(),
    fetch: (_pass, url) => Promise.resolve(new Response(`the network was asked for ${url}`)),
    connect: () => Promise.reject(new Error('no socket')),
  };

  const network = buildStandInNetwork(given, {
    'https://login.orchard.test': server.url.href,
    'https://mail.orchard.test': new URL('/mail', server.url).href,
    'https://speech.orchard.test': sockets.url.href,
  });

  const work = new AbortController();

  const opened = createNetworkPass(
    [
      { origin: 'https://login.orchard.test', within: null },
      { origin: 'https://mail.orchard.test', within: null },
      { origin: 'https://speech.orchard.test', within: null },
    ],
    work.signal,
  );

  return {
    endWork: () => {
      work.abort();
    },
    hasLeft: opened.hasLeft,
    stopStandIn: () => server.stop(true),
    readStatus: async (url: string) => {
      const answer = await network.fetch(opened.pass, url);

      return answer.status;
    },
    readUnnamed: (url: string) =>
      network.fetch(createNetworkPass([], new AbortController().signal).pass, url),
    listen: async (url: string) => {
      const socket = await network.connect(opened.pass, url, {
        headers: new Headers({ authorization: 'plum-key' }),
      });

      return Array.fromAsync(socket.messages);
    },
    listenUnnamed: (url: string) =>
      network.connect(createNetworkPass([], new AbortController().signal).pass, url),
    read: async (url: string) => {
      const answer = await network.fetch(opened.pass, url, { method: 'POST', body: 'plum' });

      return answer.text();
    },
  };
}

test('it sends a request to the stand-in of its origin, with its path and body', async () => {
  const ctx = setupTest();

  const text = await ctx.read('https://login.orchard.test/oauth/token');

  expect(text).toBe('POST /oauth/token plum');
});

test('it keeps the path of a stand-in before the path that the work named', async () => {
  const ctx = setupTest();

  const text = await ctx.read('https://mail.orchard.test/inbox');

  expect(text).toBe('POST /mail/inbox plum');
});

test('it sends any other request on', async () => {
  const ctx = setupTest();

  const text = await ctx.read('https://meadow.test/oauth/token');

  expect(text).toBe('the network was asked for https://meadow.test/oauth/token');
});

test('it reaches the stand-in alone, whatever the path says', async () => {
  const ctx = setupTest();

  const text = await ctx.read('https://login.orchard.test//meadow.test/token');

  expect(text).toMatch(/^POST \/+meadow\.test\/token plum$/u);
});

test('it counts a request to a stand-in as one that left', async () => {
  const ctx = setupTest();

  await ctx.read('https://login.orchard.test/oauth/token');

  expect(ctx.hasLeft()).toBeTrue();
});

test('it refuses the stand-in to work that never named its origin', async () => {
  const ctx = setupTest();

  await expect(ctx.readUnnamed('https://login.orchard.test/oauth/token')).rejects.toThrow(
    PlaceRefusedError,
  );
});

test('it refuses the stand-in to work that has ended', async () => {
  const ctx = setupTest();

  ctx.endWork();

  await expect(ctx.read('https://login.orchard.test/oauth/token')).rejects.toThrow(
    PlaceRefusedError,
  );
});

test('it follows no redirect, whose place the work never named', async () => {
  const ctx = setupTest();

  const status = await ctx.readStatus('https://login.orchard.test/moved');

  expect(status).toBe(307);
});

test('it counts no request to a stand-in that is down as one that left', async () => {
  const ctx = setupTest();

  await ctx.stopStandIn();

  await expect(ctx.read('https://login.orchard.test/oauth/token')).rejects.toThrow();

  expect(ctx.hasLeft()).toBeFalse();
});

test('it opens a socket to the stand-in of its origin, with its path and headers', async () => {
  const ctx = setupTest();

  const received = await ctx.listen('wss://speech.orchard.test/live');

  expect({ received, hasLeft: ctx.hasLeft() }).toStrictEqual({
    received: ['/live plum-key'],
    hasLeft: true,
  });
});

test('it opens any other socket on the network it was given', async () => {
  const ctx = setupTest();

  await expect(ctx.listen('wss://meadow.test/live')).rejects.toThrow('no socket');
});

test('it refuses a socket to work that never named the origin of its stand-in', async () => {
  const ctx = setupTest();

  await expect(ctx.listenUnnamed('wss://speech.orchard.test/live')).rejects.toThrow(
    PlaceRefusedError,
  );
});
