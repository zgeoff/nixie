import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { makeGuardedFetch } from './make-guarded-fetch.ts';

function setupTest() {
  const refused: string[] = [];

  return {
    refused,
    send: makeGuardedFetch(globalThis.fetch, (request) => {
      refused.push(request);
    }),
  };
}

test.each(['127.0.0.1', 'localhost'])('it sends a request to a server on %s', async (hostname) => {
  const ctx = setupTest();
  const server = Bun.serve({ hostname, port: 0, fetch: () => new Response('kettle on') });

  onTestFinished(() => server.stop(true));

  const response = await ctx.send(`http://${hostname}:${String(server.port)}/`);
  const body = await response.text();

  expect({ body, refused: ctx.refused }).toStrictEqual({ body: 'kettle on', refused: [] });
});

test('it sends a request to a unix socket, whatever host its URL names', async () => {
  const ctx = setupTest();
  const socketPath = join(createTempDir('guarded-fetch').path, 'kettle.sock');
  const server = Bun.serve({ unix: socketPath, fetch: () => new Response('kettle on') });

  onTestFinished(() => server.stop(true));

  const response = await ctx.send('http://kettle.invalid/', { unix: socketPath });
  const body = await response.text();

  expect({ body, refused: ctx.refused }).toStrictEqual({ body: 'kettle on', refused: [] });
});

test.each([
  ['a URL string', 'https://kettle.invalid/boil', { method: 'POST' }],
  ['a URL object', new URL('https://kettle.invalid/boil'), { method: 'POST' }],
  ['a Request', new Request('https://kettle.invalid/boil', { method: 'POST' }), undefined],
])(
  'it rejects a request to an outside host given as %s, and reports it',
  async (_label, input, init) => {
    const ctx = setupTest();

    const [sent] = await Promise.allSettled([ctx.send(input, init)]);

    expect({ status: sent.status, refused: ctx.refused }).toStrictEqual({
      status: 'rejected',
      refused: ['POST https://kettle.invalid/boil'],
    });
  },
);

test.each([
  'http://localhost.kettle.invalid/',
  'http://127.0.0.1.kettle.invalid/',
  'http://localhost@kettle.invalid/',
])('it refuses %s, whose host only looks like a loopback one', async (url) => {
  const ctx = setupTest();

  const [sent] = await Promise.allSettled([ctx.send(url)]);

  expect({ status: sent.status, refused: ctx.refused }).toStrictEqual({
    status: 'rejected',
    refused: [`GET ${url}`],
  });
});
