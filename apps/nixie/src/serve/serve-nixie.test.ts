import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveNixie } from './serve-nixie.ts';
import type { NixieServePlan } from './serve-nixie.ts';

function setupTest(hasWebDir = true) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-serve-'));
  const webDir = join(folder, 'web');

  mkdirSync(join(webDir, 'assets'), { recursive: true });
  writeFileSync(join(webDir, 'index.html'), '<p>client page</p>');
  writeFileSync(join(webDir, 'assets', 'app.js'), 'console.log("client")');
  writeFileSync(join(folder, 'secret.txt'), 'outside the web folder');

  const api: NixieServePlan['api'] = {
    answerRequest: (request) =>
      Promise.resolve(new Response(`api ${new URL(request.url).pathname}`)),
    openConnection: () => Promise.resolve(new Response('connect')),
    websocket: { message: () => {} },
  };

  const health: { read: NixieServePlan['readHealth'] } = {
    read: () => Promise.resolve({ failing: [] }),
  };

  const server = serveNixie({
    api,
    port: 0,
    readHealth: () => health.read(),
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

  return { server, read, health };
}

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

test.each([
  ['ready', 2, 200],
  ['degraded', 3, 200],
])(
  'it answers %s at /health once a worker failed %i times in a row',
  async (status, times, code) => {
    const ctx = setupTest();

    ctx.health.read = () =>
      Promise.resolve({ failing: [{ worker: 'mail.poll', times, sinceMs: 0, reason: 'refused' }] });

    const answer = await ctx.read('/health');

    expect(answer).toStrictEqual({ status: code, body: JSON.stringify({ status }), cache: null });
  },
);

test('it answers unready with 503 at /health when the store can not be read', async () => {
  const ctx = setupTest();

  ctx.health.read = () => Promise.reject(new Error('the store is closed'));

  const answer = await ctx.read('/health');

  expect(answer).toStrictEqual({ status: 503, body: '{"status":"unready"}', cache: null });
});
