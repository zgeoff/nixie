import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { store } from '../test-utils/mocks/store';
import { sendTestRequest } from '../test-utils/send-test-request';
import { startStubAPI } from '../test-utils/start-stub-api';
import { makeWebFetch } from './make-web-fetch';

async function setupTest() {
  const clientDir = await mkdtemp(join(tmpdir(), 'nixie-web-client-'));

  onTestFinished(async () => {
    await rm(clientDir, { force: true, recursive: true });
  });

  await mkdir(join(clientDir, 'assets'));

  return { clientDir };
}

test('it answers live without calling the API or Start', async () => {
  const ctx = await setupTest();

  const startFetch = mock(() => new Response('start'));

  const webFetch = makeWebFetch({
    apiURL: 'http://127.0.0.1:9',
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch,
  });

  const response = await webFetch(new Request('http://web.test/health/live'));
  const body: unknown = await response.json();

  expect(response.status).toBe(200);
  expect(body).toStrictEqual({ status: 'live' });
  expect(startFetch).not.toHaveBeenCalled();
});

test('it answers ready when the API answers', async () => {
  const ctx = await setupTest();

  const api = startStubAPI();

  const webFetch = makeWebFetch({
    apiURL: api.url,
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch: () => new Response('start'),
  });

  const response = await webFetch(new Request('http://web.test/health/ready'));
  const body: unknown = await response.json();

  expect(response.status).toBe(200);
  expect(body).toStrictEqual({ status: 'ready' });
});

test('it probes the API with no credential', async () => {
  const ctx = await setupTest();

  const api = startStubAPI();

  const webFetch = makeWebFetch({
    apiURL: api.url,
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch: () => new Response('start'),
  });

  await webFetch(
    new Request('http://web.test/health/ready', {
      headers: { authorization: 'Bearer probe-token', cookie: 'nixie_session=probe-token' },
    }),
  );

  expect(api.requests).toStrictEqual([
    { authorization: null, cookie: null, path: '/rpc/sessions/list' },
  ]);
});

test('it answers unready when the API does not answer', async () => {
  const ctx = await setupTest();

  const answerRequest = mock(() => new Response());
  const closed = Bun.serve({ fetch: answerRequest, hostname: '127.0.0.1', port: 0 });
  const apiURL = `http://127.0.0.1:${closed.port}`;

  await closed.stop(true);

  const webFetch = makeWebFetch({
    apiURL,
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch: () => new Response('start'),
  });

  const response = await webFetch(new Request('http://web.test/health/ready'));
  const body: unknown = await response.json();

  expect(response.status).toBe(503);
  expect(body).toStrictEqual({ status: 'unready', unready: ['api'] });
});

test('it serves a built browser asset', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.clientDir, 'assets', 'index-abc.js'), 'console.log("hi");');

  const webFetch = makeWebFetch({
    apiURL: 'http://127.0.0.1:9',
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch: () => new Response('start'),
  });

  const response = await webFetch(new Request('http://web.test/assets/index-abc.js'));
  const body = await response.text();

  expect(body).toBe('console.log("hi");');
});

test('it serves the web app manifest for an hour', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.clientDir, 'manifest.webmanifest'), '{"name":"nixie"}');

  const webFetch = makeWebFetch({
    apiURL: 'http://127.0.0.1:9',
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch: () => new Response('start'),
  });

  const response = await webFetch(new Request('http://web.test/manifest.webmanifest'));
  const body = await response.text();

  expect(body).toBe('{"name":"nixie"}');
  expect(response.headers.get('content-type')).toBe('application/manifest+json');
  expect(response.headers.get('cache-control')).toBe('public, max-age=3600');
});

test('it serves an app icon for an hour', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.clientDir, 'icons'));
  await writeFile(join(ctx.clientDir, 'icons', 'icon-192.png'), 'png');

  const webFetch = makeWebFetch({
    apiURL: 'http://127.0.0.1:9',
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch: () => new Response('start'),
  });

  const response = await webFetch(new Request('http://web.test/icons/icon-192.png'));
  const body = await response.text();

  expect(body).toBe('png');
  expect(response.headers.get('content-type')).toBe('image/png');
  expect(response.headers.get('cache-control')).toBe('public, max-age=3600');
});

// A PNG holds its width and height as 4-byte integers at bytes 16 and 20, inside its header chunk.
test('it serves each icon the manifest lists at its listed size', async () => {
  const publicDir = join(import.meta.dir, '..', '..', 'public');

  const manifestJSON: unknown = await Bun.file(join(publicDir, 'manifest.webmanifest')).json();

  const iconSchema = z.record(z.string(), z.string());
  const manifest = z.object({ icons: z.array(iconSchema) }).parse(manifestJSON);

  const icons = manifest.icons.map((icon) => {
    const sizes = icon['sizes'];
    const path = icon['src'];

    invariant(sizes !== undefined && path !== undefined, 'an icon lists its size and its path');

    return { sizes, path };
  });

  const webFetch = makeWebFetch({
    apiURL: 'http://127.0.0.1:9',
    fetch: sendTestRequest,
    clientDir: publicDir,
    startFetch: () => new Response('start'),
  });

  const sizes = await Promise.all(
    icons.map(async (icon) => {
      const response = await webFetch(new Request(`http://web.test${icon.path}`));
      const bytes = await response.arrayBuffer();

      const view = new DataView(bytes);

      return `${view.getUint32(16)}x${view.getUint32(20)}`;
    }),
  );

  expect(sizes).toStrictEqual(icons.map((icon) => icon.sizes));
});

test('it sends any other file at the root of the browser assets to Start', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.clientDir, 'secret.txt'), 'outside');

  const webFetch = makeWebFetch({
    apiURL: 'http://127.0.0.1:9',
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch: () => new Response('start'),
  });

  const response = await webFetch(new Request('http://web.test/secret.txt'));
  const body = await response.text();

  expect(body).toBe('start');
});

test('it never serves a file outside the browser assets', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.clientDir, 'secret.txt'), 'outside');

  const webFetch = makeWebFetch({
    apiURL: 'http://127.0.0.1:9',
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch: () => new Response('start'),
  });

  const response = await webFetch(new Request('http://web.test/assets/%2e%2e/secret.txt'));
  const body = await response.text();

  expect(body).toBe('start');
});

test('it sends every other path to Start', async () => {
  const ctx = await setupTest();

  const startFetch = mock(() => new Response('start'));

  const webFetch = makeWebFetch({
    apiURL: 'http://127.0.0.1:9',
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch,
  });

  const response = await webFetch(new Request('http://web.test/'));
  const body = await response.text();

  expect(body).toBe('start');
  expect(startFetch).toHaveBeenCalledOnce();
});

test('it marks a rendered page private to the browser that asked for it', async () => {
  const ctx = await setupTest();

  const webFetch = makeWebFetch({
    apiURL: 'http://127.0.0.1:9',
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch: () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } }),
  });

  const response = await webFetch(new Request('http://web.test/'));

  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('vary')).toBe('cookie');
});

test('it gives the device page a content security policy that forbids framing', async () => {
  const ctx = await setupTest();

  const webFetch = makeWebFetch({
    apiURL: 'http://127.0.0.1:9',
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch: () => new Response('page'),
  });

  const response = await webFetch(new Request('http://web.test/device'));

  const policy = response.headers.get('content-security-policy') ?? '';

  expect(policy.split('; ')).toIncludeAllMembers([
    "default-src 'self'",
    "connect-src 'self'",
    "frame-src 'self'",
    "frame-ancestors 'none'",
  ]);
});

test('it keeps the device page private like every other page', async () => {
  const ctx = await setupTest();

  const webFetch = makeWebFetch({
    apiURL: 'http://127.0.0.1:9',
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch: () => new Response('page'),
  });

  const response = await webFetch(new Request('http://web.test/device'));

  expect(response.headers.get('cache-control')).toBe('private, no-store');
});

test.each(['/', '/computer', '/device', '/device-view'])(
  'it forbids any site to frame the page at %s',
  async (path) => {
    const ctx = await setupTest();

    const webFetch = makeWebFetch({
      apiURL: 'http://127.0.0.1:9',
      fetch: sendTestRequest,
      clientDir: ctx.clientDir,
      startFetch: () => new Response('page'),
    });

    const response = await webFetch(new Request(`http://web.test${path}`));

    expect([
      response.headers.get('x-frame-options'),
      response.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"),
    ]).toStrictEqual(['DENY', true]);
  },
);

test.each(['/', '/device-view'])(
  'it lets %s frame inline mail and pages on the same origin',
  async (path) => {
    const ctx = await setupTest();

    const webFetch = makeWebFetch({
      apiURL: 'http://127.0.0.1:9',
      fetch: sendTestRequest,
      clientDir: ctx.clientDir,
      startFetch: () => new Response('page'),
    });

    const response = await webFetch(new Request(`http://web.test${path}`));

    expect(response.headers.get('content-security-policy')).toBe(
      "frame-ancestors 'none'; frame-src about: 'self'",
    );
  },
);

test('it answers the return route of a Google consent from the API, and never renders a page for it', async () => {
  const ctx = await setupTest();

  const api = startStubAPI();
  const startFetch = mock(() => new Response('start'));

  const session = await store.sessions.create({});

  const webFetch = makeWebFetch({
    apiURL: api.url,
    fetch: sendTestRequest,
    clientDir: ctx.clientDir,
    startFetch,
  });

  const response = await webFetch(
    new Request('http://web.test/connections/google/return?state=abc&code=4%2F0Ab', {
      headers: { cookie: `nixie_session=${session.token}` },
    }),
  );

  expect([
    response.status,
    api.requests.map((request) => request.path),
    startFetch.mock.calls.length,
  ]).toStrictEqual([400, ['/rpc/nixie/read', '/rpc/connections/finishConsent'], 0]);
});
