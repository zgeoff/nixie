import { expect, onTestFinished, test } from 'bun:test';
import { connect } from 'node:net';
import type { HostForward } from '@heynixie/sandbox';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import invariant from 'tiny-invariant';
import { buildSwitchedSite } from './build-switched-site.ts';

async function setupTest() {
  const fake = createFakeRuntime();
  const given: HostForward[] = [];

  const [shop, proxy] = ['the shop', 'the proxy'].map((name) => {
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response(name) });

    onTestFinished(() => server.stop(true));

    return server.port;
  });

  invariant(shop !== undefined && proxy !== undefined, 'both servers have a port');

  const runtime = buildSwitchedSite(
    {
      ...fake.runtime,
      create: (id, spec, answer, forwards = []) => {
        given.push(...forwards);

        return fake.runtime.create(id, spec, answer);
      },
    },
    { host: 'tide-shop.example', port: shop },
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

  // Sends a request to the port as a browser sends one to its proxy.
  const ask = async (address: string): Promise<string> => {
    const heard = Promise.withResolvers<string>();
    const socket = connect({ host: '127.0.0.1', port: forward.hostPort });
    const chunks: string[] = [];

    socket.on('data', (chunk) => {
      chunks.push(chunk.toString());
    });

    socket.on('close', () => {
      heard.resolve(chunks.join(''));
    });

    socket.write(`GET ${address} HTTP/1.1\r\nHost: x.example\r\nConnection: close\r\n\r\n`);

    const answer = await heard.promise;

    return answer.split('\r\n\r\n')[1] ?? '';
  };

  return { ask };
}

test('it leads the made-up site to its stand-in, and every other address to the proxy', async () => {
  const ctx = await setupTest();

  expect([
    await ctx.ask('http://tide-shop.example/order'),
    await ctx.ask('http://tide-shop.example.reef.example/order'),
    await ctx.ask('http://reef.example/tide-shop.example'),
  ]).toStrictEqual(['the shop', 'the proxy', 'the proxy']);
});
