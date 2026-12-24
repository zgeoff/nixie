import { expect, test } from 'bun:test';
import { createNetworkPass } from '@heynixie/kernel/test-utils';
import type { Network } from '@heynixie/network';
import { buildRecordedPushNetwork } from './build-recorded-push-network.ts';

function setupTest() {
  const lines: string[] = [];

  const given: Network = {
    localOrigins: new Set(),
    fetch: (_pass, url) => Promise.resolve(new Response(`the network was asked for ${url}`)),
    connect: () => Promise.reject(new Error('no socket')),
  };

  const network = buildRecordedPushNetwork(given, (line) => {
    lines.push(line);
  });

  const pass = createNetworkPass([], new AbortController().signal).pass;

  return { lines, post: (url: string, body: Uint8Array) => network.fetch(pass, url, { body }) };
}

test('it sends a request to any other address on', async () => {
  const ctx = setupTest();

  const answer = await ctx.post('https://push.meadow.test/send/1', new Uint8Array());
  const text = await answer.text();

  expect([text, ctx.lines]).toStrictEqual([
    'the network was asked for https://push.meadow.test/send/1',
    [],
  ]);
});

test('it fails a push that the browser could not read', () => {
  const ctx = setupTest();

  // Any 32 small bytes are a private key.
  const privateKey = Buffer.alloc(32, 7).toString('base64url');
  const auth = Buffer.alloc(16).toString('base64url');

  expect(() =>
    ctx.post(`https://push.verify.test/send/${privateKey}.${auth}`, new Uint8Array(120)),
  ).toThrow();
});
