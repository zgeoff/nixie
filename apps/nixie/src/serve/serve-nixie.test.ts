import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manualClock } from '@heynixie/kernel/test-utils';
import type { HTTPTransport } from '../transport/types.ts';
import { serveNixie } from './serve-nixie.ts';

function setupTest(hasWebDir = true) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-serve-'));
  const webDir = join(folder, 'web');

  mkdirSync(join(webDir, 'assets'), { recursive: true });
  writeFileSync(join(webDir, 'index.html'), '<p>client page</p>');
  writeFileSync(join(webDir, 'assets', 'app.js'), 'console.log("client")');
  writeFileSync(join(folder, 'secret.txt'), 'outside the web folder');
  symlinkSync(folder, join(webDir, 'linked'));

  const api: Pick<HTTPTransport, 'answerRequest'> = {
    answerRequest: (request) =>
      Promise.resolve(new Response(`api ${new URL(request.url).pathname}`)),
  };

  const store = { isReadable: true, isStuck: false };
  const clock = manualClock(1_800_000_000_000);
  const stuckRead = Promise.withResolvers<void>();

  const server = serveNixie({
    api,
    readHeadSeq: () => {
      if (store.isStuck) {
        stuckRead.resolve();

        return Promise.withResolvers<number>().promise;
      }

      return store.isReadable
        ? Promise.resolve(7)
        : Promise.reject(new Error('the store is closed'));
    },
    clock,
    port: 0,
    ...(hasWebDir ? { webDir } : {}),
  });

  onTestFinished(async () => {
    await server.stop();

    rmSync(folder, { recursive: true, force: true });
  });

  const read = async (path: string) => {
    const response = await fetch(`${server.url}${path}`);

    return {
      status: response.status,
      body: await response.text(),
      cache: response.headers.get('cache-control'),
    };
  };

  return {
    server,
    read,
    closeStore: () => {
      store.isReadable = false;
    },
    stickStore: () => {
      store.isStuck = true;
    },
    clock,
    waitForStuckRead: () => stuckRead.promise,
  };
}

test.each(['/health/live', '/health/ready'])(
  'it answers %s as ready while the store reads',
  async (path) => {
    const ctx = setupTest();

    const health = await ctx.read(path);

    expect({ status: health.status, body: health.body }).toStrictEqual({
      status: 200,
      body: '{"status":"ready"}',
    });
  },
);

test('it answers readiness as unready, with 503, when the store cannot be read', async () => {
  const ctx = setupTest();

  ctx.closeStore();

  const health = await ctx.read('/health/ready');

  expect({ status: health.status, body: health.body }).toStrictEqual({
    status: 503,
    body: '{"status":"unready"}',
  });
});

test('it answers readiness as unready, with 503, once 2 s pass with the store read unanswered', async () => {
  const ctx = setupTest();

  ctx.stickStore();

  const pending = ctx.read('/health/ready');

  await ctx.waitForStuckRead();

  ctx.clock.advance(2000);

  const health = await pending;

  expect({ status: health.status, body: health.body }).toStrictEqual({
    status: 503,
    body: '{"status":"unready"}',
  });
});

test('it answers liveness as ready while the store cannot be read', async () => {
  const ctx = setupTest();

  ctx.closeStore();

  const health = await ctx.read('/health/live');

  expect({ status: health.status, body: health.body }).toStrictEqual({
    status: 200,
    body: '{"status":"ready"}',
  });
});

test('it listens on loopback only', () => {
  const ctx = setupTest();

  expect(ctx.server.url).toStartWith('http://127.0.0.1:');
});

test.each([
  ['the API at /rpc', '/rpc', 'api /rpc'],
  ['an API procedure under /rpc', '/rpc/conversation/read', 'api /rpc/conversation/read'],
  ['a built asset', '/assets/app.js', 'console.log("client")'],
  ['the root as the client page', '/', '<p>client page</p>'],
  ['a page path as the client page', '/conversation/today', '<p>client page</p>'],
  ['a link outside the web folder as the client page', '/linked/secret.txt', '<p>client page</p>'],
  [
    'a path that climbs out of the web folder as the client page',
    '/assets/%2e%2e/%2e%2e/secret.txt',
    '<p>client page</p>',
  ],
])('it answers %s', async (_name, path, body) => {
  const ctx = setupTest();

  const answer = await ctx.read(path);

  expect(answer).toMatchObject({ status: 200, body });
});

test('it tells the browser not to keep the client page, so a new build shows at once', async () => {
  const ctx = setupTest();

  const answer = await ctx.read('/conversation');

  expect(answer).toMatchObject({ cache: 'no-store' });
});

test('it answers the API alone, and says how to serve the client, when it has no web folder', async () => {
  const ctx = setupTest(false);

  expect({ api: await ctx.read('/rpc/x'), page: await ctx.read('/') }).toMatchObject({
    api: { status: 200, body: 'api /rpc/x' },
    page: {
      status: 404,
      body: 'this nixie serves no web client; set NIXIE_WEB_DIR to its build folder',
    },
  });
});
