import { expect, onTestFinished, test } from 'bun:test';
import { createNetworkPass } from '@heynixie/kernel/test-utils';
import type { Network } from '@heynixie/network';
import { buildStandInNetwork } from './build-stand-in-network.ts';

function setupTest() {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) =>
      new Response(`${request.method} ${new URL(request.url).pathname} ${await request.text()}`),
  });

  onTestFinished(() => server.stop(true));

  const given: Network = {
    localOrigins: new Set(),
    fetch: (_pass, url) => Promise.resolve(new Response(`the network was asked for ${url}`)),
    connect: () => Promise.reject(new Error('no socket')),
  };

  const network = buildStandInNetwork(given, { 'https://login.orchard.test': server.url.href });
  const pass = createNetworkPass([], new AbortController().signal).pass;

  return {
    read: async (url: string) => {
      const answer = await network.fetch(pass, url, { method: 'POST', body: 'plum' });

      return answer.text();
    },
  };
}

test('it sends a request to the stand-in of its origin, with its path and body', async () => {
  const ctx = setupTest();

  const text = await ctx.read('https://login.orchard.test/oauth/token');

  expect(text).toBe('POST /oauth/token plum');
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
