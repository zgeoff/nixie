import { expect, test } from 'bun:test';
import { PlaceRefusedError } from '@heynixie/kernel';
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

  // The post of a piece of work that named only this place.
  const makePost = (origin: string) => {
    const pass = createNetworkPass([{ origin, within: null }], new AbortController().signal).pass;

    return (url: string, body: Uint8Array) => network.fetch(pass, url, { body });
  };

  return { lines, makePost };
}

test('it sends a request to any other address on', async () => {
  const ctx = setupTest();
  const post = ctx.makePost('https://push.meadow.test');

  const answer = await post('https://push.meadow.test/send/1', new Uint8Array());
  const text = await answer.text();

  expect([text, ctx.lines]).toStrictEqual([
    'the network was asked for https://push.meadow.test/send/1',
    [],
  ]);
});

test('it fails a push that the browser could not read', () => {
  const ctx = setupTest();
  const post = ctx.makePost('https://push.verify.test');

  // Any 32 small bytes are a private key.
  const privateKey = Buffer.alloc(32, 7).toString('base64url');
  const auth = Buffer.alloc(16).toString('base64url');

  expect(() =>
    post(`https://push.verify.test/send/${privateKey}.${auth}`, new Uint8Array(120)),
  ).toThrow();
});

test('it refuses a push to a place that the work never named', () => {
  const ctx = setupTest();
  const post = ctx.makePost('https://push.meadow.test');

  expect(() => post('https://push.verify.test/send/1', new Uint8Array())).toThrowWithMessage(
    PlaceRefusedError,
    /the work never named it/u,
  );

  expect(ctx.lines).toStrictEqual([]);
});
