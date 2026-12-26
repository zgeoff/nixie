import { expect, onTestFinished, test } from 'bun:test';
import { connect } from 'node:net';
import type { HostForward } from '@heynixie/sandbox';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildSwitchedSite } from './build-switched-site.ts';

async function setupTest() {
  const fake = createFakeRuntime();
  const given: HostForward[] = [];

  const [shop, secureShop, proxy] = ['the shop', 'the secure shop', 'the proxy'].map((name) => {
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response(name) });

    onTestFinished(() => server.stop(true));

    return server.port;
  });

  invariant(
    shop !== undefined && secureShop !== undefined && proxy !== undefined,
    'every server has a port',
  );

  const runtime = buildSwitchedSite(
    {
      ...fake.runtime,
      create: (id, spec, answer, forwards = []) => {
        given.push(...forwards);

        return fake.runtime.create(id, spec, answer);
      },
    },
    {
      hosts: ['tide-shop.example', 'tide-bank.example'],
      port: shop,
      securePort: secureShop,
    },
  );

  await runtime.create(
    'desk-1',
    {
      image: 'desk',
      limits: { vcpus: 1, memoryMiB: 512, diskMiB: 512 },
      network: 'public',
    },
    null,
    [{ guestPort: 8902, hostPort: proxy }],
  );

  const [forward] = given;

  invariant(forward !== undefined, 'the sandbox got its forward');

  const openSocket = () => {
    const closed = Promise.withResolvers<string>();
    const socket = connect({ host: '127.0.0.1', port: forward.hostPort });
    const chunks: string[] = [];

    socket.on('data', (chunk) => {
      chunks.push(chunk.toString());
    });

    socket.on('close', () => {
      closed.resolve(chunks.join(''));
    });

    return { socket, chunks, closed: closed.promise };
  };

  return {
    // Sends a request to the port as a browser sends one to its proxy.
    ask: async (address: string): Promise<string> => {
      const opened = openSocket();

      opened.socket.write(
        `GET ${address} HTTP/1.1\r\nHost: x.example\r\nConnection: close\r\n\r\n`,
      );

      const answer = await opened.closed;

      return answer.split('\r\n\r\n')[1] ?? '';
    },

    // Asks for a tunnel, and sends a request through it once it is open.
    askThroughTunnel: async (target: string): Promise<string> => {
      const opened = openSocket();

      opened.socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);

      await waitFor(() => {
        expect(opened.chunks.join('')).toInclude('200 Connection established');
      });

      opened.socket.write('GET / HTTP/1.1\r\nHost: x.example\r\nConnection: close\r\n\r\n');

      const answer = await opened.closed;

      return answer.split('\r\n\r\n')[2] ?? '';
    },
  };
}

test('it leads each made-up site to the stand-in, and every other address to the proxy', async () => {
  const ctx = await setupTest();

  expect([
    await ctx.ask('http://tide-shop.example/order'),
    await ctx.ask('http://tide-bank.example/check'),
    await ctx.ask('http://tide-shop.example.reef.example/order'),
    await ctx.ask('http://reef.example/tide-shop.example'),
  ]).toStrictEqual(['the shop', 'the shop', 'the proxy', 'the proxy']);
});

test('it opens a tunnel to the secure port of the made-up site', async () => {
  const ctx = await setupTest();
  const answer = await ctx.askThroughTunnel('tide-shop.example:443');

  expect(answer).toBe('the secure shop');
});
