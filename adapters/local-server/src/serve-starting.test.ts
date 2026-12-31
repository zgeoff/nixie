import { expect, onTestFinished, test } from 'bun:test';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildHostClient } from '@heynixie/contract/host';
import type { ServerSocket } from '@heynixie/http-surface';
import { toSettledResult } from '@zgeoff/std';
import { withFileLock } from '@zgeoff/std/with-file-lock';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { start } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';
import { serveStarting } from './serve-starting.ts';
import { connectToPort } from './test-utils/connect-to-port.ts';
import { readRawPath } from './test-utils/read-raw-path.ts';
import type { AttachedParts, ServeStartingOptions } from './types.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-listen-'));
  const webDir = join(folder, 'web');
  const socketPath = join(folder, 'beds.sock');

  const stack = new AsyncDisposableStack();

  onTestFinished(async () => {
    await stack.disposeAsync();

    rmSync(folder, { recursive: true, force: true });
  });

  mkdirSync(join(webDir, 'assets'), { recursive: true });
  mkdirSync(join(webDir, 'icons'));
  writeFileSync(join(webDir, 'index.html'), '<p>client page</p>');
  writeFileSync(join(webDir, 'assets', 'app-4f2a.js'), 'console.log("client")');
  writeFileSync(join(webDir, 'icons', 'icon-192.png'), 'png');
  writeFileSync(join(webDir, 'manifest.webmanifest'), '{"name":"nixie"}');
  writeFileSync(join(webDir, 'service-worker.js'), 'console.log("worker")');
  writeFileSync(join(webDir, 'notes.txt'), 'not part of the client');
  writeFileSync(join(folder, 'secret.txt'), 'outside the web folder');

  const clock = createFakeClock({ startMs: 1000 });
  const health: { status: 'ready' | 'degraded' | 'unready' } = { status: 'ready' };
  const ends = { count: 0, sockets: 0 };
  const lines: Readonly<Record<string, unknown>>[] = [];

  const log: ServeStartingOptions['log'] = (event, fields, level) => {
    lines.push({ event, level, ...fields });
  };

  const parts = {
    web: {
      answerRequest: (request) =>
        Promise.resolve(new Response(`api ${new URL(request.url).pathname}`)),

      // An echo, which says no more than the web server's own events allow it to.
      answerConnection: (_request, accept) => {
        const held: { socket: ServerSocket | null } = { socket: null };

        accept({
          opened: (socket) => {
            held.socket = socket;

            socket.send('open');
            socket.ping();
          },
          received: (data) => {
            held.socket?.send(data);

            if (data === 'close') {
              held.socket?.close(4408);
            }
          },
          answered: () => {
            held.socket?.send(new Uint8Array([7]));
          },
          closed: () => {
            ends.sockets += 1;
          },
        });

        return Promise.resolve(null);
      },
      stop: () => {
        ends.count += 1;
      },
    },
    health: { readStatus: () => health.status },
    commands: {
      issueCode: () => Promise.resolve({ code: 'BEANS-PEAS1', expiresAtMs: 9000 }),
      readHealth: () => ({
        status: health.status,
        parts: [{ part: 'disk', isReady: false, reason: 'the volume that holds beds is 93% full' }],
      }),
      backup: (to) =>
        Promise.resolve({
          kind: 'written',
          copyID: to,
          copyMs: 4,
          files: {
            kept: 3,
            missing: [{ fileID: 'beans', mediaType: 'image/png', uploadedAtMs: 1000 }],
          },
        }),
      exportLog: () => Promise.resolve({ kind: 'asked' }),
      act: (action) => Promise.resolve({ kind: 'done', value: action }),
    },
  } satisfies AttachedParts;

  const host = buildHostClient(socketPath, fetch);

  return {
    webDir,
    socketPath,
    clock,
    health,
    ends,
    lines,
    parts,
    host,
    serve: (options: Partial<ServeStartingOptions> = {}) =>
      serveStarting({
        listen: { hostname: '127.0.0.1', port: 0 },
        webDir,
        socketPath,
        clock,
        log,
        ...options,
      }),

    // Serves until the test ends, with every request sent to the port it took.
    open: async (options: Partial<ServeStartingOptions> = {}) => {
      const served = await serveStarting({
        listen: { hostname: '127.0.0.1', port: 0 },
        webDir,
        socketPath,
        clock,
        log,
        ...options,
      });

      invariant(served.kind === 'serving', `it did not serve: ${JSON.stringify(served)}`);

      stack.defer(() => served.listening.stop());

      const port = served.listening.port ?? 0;

      return {
        listening: served.listening,
        port,
        read: async (path: string, init: RequestInit = {}) => {
          const response = await fetch(`http://127.0.0.1:${String(port)}${path}`, init);

          return {
            status: response.status,
            body: await response.text(),
            cache: response.headers.get('cache-control'),
            policy: response.headers.get('content-security-policy'),
            frame: response.headers.get('x-frame-options'),
          };
        },
      };
    },

    // Stands for the socket a killed nixie leaves: a listener removes only the name it opened, so the
    // renamed socket stays, and nothing answers on it.
    leaveSocket: () => {
      const openedPath = join(folder, 'opened.sock');
      const listener = Bun.listen({ unix: openedPath, socket: { data: () => void 0 } });

      renameSync(openedPath, socketPath);

      listener.stop(true);
    },
  };
}

test('it answers liveness as ready, and all else as unready or starting, until a host is attached', async () => {
  const ctx = setupTest();

  const open = await ctx.open();

  const answers = await Promise.all(
    ['/health/live', '/health/ready', '/rpc/operations/list', '/'].map((path) => open.read(path)),
  );

  expect(answers).toStrictEqual([
    { status: 200, body: '{"status":"ready"}', cache: null, policy: null, frame: null },
    { status: 503, body: '{"status":"unready"}', cache: null, policy: null, frame: null },
    { status: 503, body: '{"status":"unready"}', cache: null, policy: null, frame: null },
    {
      status: 503,
      body: 'nixie is starting or stopping; try again in a moment',
      cache: 'private, no-store',
      policy: "frame-ancestors 'none'; frame-src about: 'self'",
      frame: 'DENY',
    },
  ]);
});

test('it answers health on the host socket, and every other command as starting, until a host is attached', async () => {
  const ctx = setupTest();

  await ctx.open();

  const health = await ctx.host.health({});

  const refused = await Promise.all(
    [
      ctx.host.ping({}),
      ctx.host.issueCode({}),
      ctx.host.backup({ folder: '/beds' }),
      ctx.host.exportLog({ path: '/beds.db' }),
      ctx.host.act({ operation: 'beds.list', input: {} }),
    ].map((call) => call.then(() => 'answered').catch((error: unknown) => error)),
  );

  expect({ health, refused }).toStrictEqual({
    health: { status: 'unready', parts: [] },
    refused: Array.from({ length: 5 }, () => expect.objectContaining({ code: 'STARTING' })),
  });
});

test('it refuses each command that the attached host does not have', async () => {
  const ctx = setupTest();

  const open = await ctx.open({ listen: null });

  open.listening.attach({
    web: null,
    health: ctx.parts.health,
    commands: {
      issueCode: ctx.parts.commands.issueCode,
      readHealth: ctx.parts.commands.readHealth,
    },
  });

  const issued = await ctx.host.issueCode({});
  const backup = await toSettledResult(ctx.host.backup({ folder: '/garden' }));
  const exported = await toSettledResult(ctx.host.exportLog({ path: '/garden.ndjson' }));
  const acted = await toSettledResult(ctx.host.act({ operation: 'beds.list', input: {} }));

  expect({ issued, backup, exported, acted }).toStrictEqual({
    acted: { status: 'rejected', reason: expect.objectContaining({ code: 'UNSUPPORTED' }) },
    issued: { code: 'BEANS-PEAS1', expiresAtMs: 9000 },
    backup: { status: 'rejected', reason: expect.objectContaining({ code: 'UNSUPPORTED' }) },
    exported: { status: 'rejected', reason: expect.objectContaining({ code: 'UNSUPPORTED' }) },
  });
});

test('it runs the commands of the host that is attached', async () => {
  const ctx = setupTest();

  const open = await ctx.open();

  open.listening.attach(ctx.parts);

  const answers = [
    await ctx.host.health({}),
    await ctx.host.ping({}),
    await ctx.host.issueCode({}),
    await ctx.host.backup({ folder: '/beds' }),
    await ctx.host.exportLog({ path: '/beds.db' }),
    await ctx.host.act({ operation: 'beds.dig', input: { deep: true } }),
  ];

  expect(answers).toStrictEqual([
    {
      status: 'ready',
      parts: [{ part: 'disk', isReady: false, reason: 'the volume that holds beds is 93% full' }],
    },
    {},
    { code: 'BEANS-PEAS1', expiresAtMs: 9000 },
    {
      kind: 'written',
      copyID: '/beds',
      copyMs: 4,
      files: {
        kept: 3,
        missing: [{ fileID: 'beans', mediaType: 'image/png', uploadedAtMs: 1000 }],
      },
    },
    { kind: 'asked' },
    { kind: 'done', value: { operation: 'beds.dig', input: { deep: true } } },
  ]);
});

test.each([
  { status: 'ready' as const, code: 200 },
  { status: 'degraded' as const, code: 200 },
  { status: 'unready' as const, code: 503 },
])('it answers readiness of a host that is $status with $code', async (row) => {
  const ctx = setupTest();

  const open = await ctx.open();

  open.listening.attach(ctx.parts);

  ctx.health.status = row.status;

  const answer = await open.read('/health/ready');

  expect(answer).toMatchObject({ status: row.code, body: `{"status":"${row.status}"}` });
});

test.each([
  ['the API at /rpc', '/rpc', { body: 'api /rpc', cache: null, policy: null, frame: null }],
  [
    'a procedure under /rpc',
    '/rpc/live/show',
    { body: 'api /rpc/live/show', cache: null, policy: null, frame: null },
  ],
  [
    'a hashed file, which a browser keeps for a year',
    '/assets/app-4f2a.js',
    {
      body: 'console.log("client")',
      cache: 'public, max-age=31536000, immutable',
      policy: null,
      frame: null,
    },
  ],
  [
    'the web app manifest, which a browser keeps for an hour',
    '/manifest.webmanifest',
    { body: '{"name":"nixie"}', cache: 'public, max-age=3600', policy: null, frame: null },
  ],
  [
    'the service worker, which a browser asks for each time',
    '/service-worker.js',
    { body: 'console.log("worker")', cache: 'no-cache', policy: null, frame: null },
  ],
  [
    'an app icon, which a browser keeps for an hour',
    '/icons/icon-192.png',
    { body: 'png', cache: 'public, max-age=3600', policy: null, frame: null },
  ],
  [
    'the root as a page that is private and forbids framing',
    '/',
    {
      body: '<p>client page</p>',
      cache: 'private, no-store',
      policy: "frame-ancestors 'none'; frame-src about: 'self'",
      frame: 'DENY',
    },
  ],
  [
    'any other path as a page that is private and forbids framing',
    '/conversation/today',
    {
      body: '<p>client page</p>',
      cache: 'private, no-store',
      policy: "frame-ancestors 'none'; frame-src about: 'self'",
      frame: 'DENY',
    },
  ],
  [
    'index.html by its name as a page',
    '/index.html',
    {
      body: '<p>client page</p>',
      cache: 'private, no-store',
      policy: "frame-ancestors 'none'; frame-src about: 'self'",
      frame: 'DENY',
    },
  ],
  [
    'any other file at the root as a page',
    '/notes.txt',
    {
      body: '<p>client page</p>',
      cache: 'private, no-store',
      policy: "frame-ancestors 'none'; frame-src about: 'self'",
      frame: 'DENY',
    },
  ],
])('it answers %s', async (_name, path, expected) => {
  const ctx = setupTest();

  const open = await ctx.open();

  open.listening.attach(ctx.parts);

  const answer = await open.read(path);

  expect(answer).toStrictEqual({ status: 200, ...expected });
});

// fetch resolves each climb before it sends the path, so these go to the server as raw text.
test.each([
  '/../secret.txt',
  '/assets/%2e%2e/%2e%2e/secret.txt',
  '/assets/%2e%2e%2f%2e%2e%2fsecret.txt',
])('it answers %s, which climbs out of the web folder, as the client page', async (path) => {
  const ctx = setupTest();

  const open = await ctx.open();

  open.listening.attach(ctx.parts);

  const answer = await readRawPath(open.port, path);

  expect(answer).toEndWith('<p>client page</p>');
});

test.each(['GET', 'HEAD'])(
  'it answers a %s of a page with 500 when its web folder has no index.html',
  async (method) => {
    const ctx = setupTest();

    const open = await ctx.open();

    open.listening.attach(ctx.parts);

    rmSync(join(ctx.webDir, 'index.html'));

    const answer = await open.read('/', { method });

    expect(answer).toMatchObject({
      status: 500,
      cache: 'private, no-store',
      policy: "frame-ancestors 'none'; frame-src about: 'self'",
      frame: 'DENY',
    });
  },
);

test('it answers the API alone, and says how to serve the client, when it has no web folder', async () => {
  const ctx = setupTest();

  const open = await ctx.open({ webDir: null });

  open.listening.attach(ctx.parts);

  expect({ api: await open.read('/rpc/x'), page: await open.read('/') }).toMatchObject({
    api: { status: 200, body: 'api /rpc/x' },
    page: {
      status: 404,
      body: 'this nixie serves no web client; set NIXIE_WEB_DIR to its build folder',
    },
  });
});

test.each(['/health/ready', '/', '/rpc/operations/list'])(
  'it refuses a request for %s whose host is no host with an empty 400, and logs nothing',
  async (path) => {
    const ctx = setupTest();

    const open = await ctx.open();

    open.listening.attach(ctx.parts);

    const answer = await readRawPath(open.port, path, '[marrowfat');

    expect({ answer, lines: ctx.lines }).toStrictEqual({
      answer: expect.stringMatching(/^HTTP\/1\.1 400 [^<]*\r\n\r\n$/u),
      lines: [],
    });
  },
);

test('it refuses a command whose host is no host with an empty 400, and logs nothing', async () => {
  const ctx = setupTest();

  await ctx.open();

  const answer = await readRawPath(ctx.socketPath, '/rpc/ping', '[marrowfat');

  expect({ answer, lines: ctx.lines }).toStrictEqual({
    answer: expect.stringMatching(/^HTTP\/1\.1 400 [^<]*\r\n\r\n$/u),
    lines: [],
  });
});

test('it refuses a file whose path is too long for the system with 414, and logs nothing', async () => {
  const ctx = setupTest();

  const open = await ctx.open();

  open.listening.attach(ctx.parts);

  const answer = await open.read(`/assets/${'marrowfat-'.repeat(500)}.js`);

  expect({ answer, lines: ctx.lines }).toStrictEqual({
    answer: {
      status: 414,
      body: 'the address of this file is too long',
      cache: 'private, no-store',
      policy: "frame-ancestors 'none'; frame-src about: 'self'",
      frame: 'DENY',
    },
    lines: [],
  });
});

test('it answers a request that throws with one word, and logs the class of the error alone', async () => {
  const ctx = setupTest();

  const open = await ctx.open();

  open.listening.attach({
    ...ctx.parts,
    web: {
      ...ctx.parts.web,
      answerRequest: () => Promise.reject(new RangeError('the marrowfat bed flooded')),
    },
  });

  const answer = await open.read('/rpc/act');

  expect({ answer, lines: ctx.lines }).toStrictEqual({
    answer: {
      status: 500,
      body: '{"status":"unready"}',
      cache: 'private, no-store',
      policy: "frame-ancestors 'none'; frame-src about: 'self'",
      frame: 'DENY',
    },
    lines: [{ event: 'web.request_failed', level: 'error', error: 'RangeError' }],
  });
});

test('it logs the class of the error alone when a command throws', async () => {
  const ctx = setupTest();

  const open = await ctx.open();

  open.listening.attach({
    ...ctx.parts,
    commands: {
      ...ctx.parts.commands,
      issueCode: () => Promise.reject(new RangeError('the marrowfat bed flooded')),
    },
  });

  const issued = await toSettledResult(ctx.host.issueCode({}));

  expect({ issued: issued.status, lines: ctx.lines }).toStrictEqual({
    issued: 'rejected',
    lines: [{ event: 'host.request_failed', level: 'error', error: 'RangeError' }],
  });
});

// Bun prints past what a test in its process can read, so the server runs in one of its own.
test.each([
  ['a health status that throws', '/health/ready', 'RangeError'],
  ['an answer that rejects', '/rpc/reject', 'RangeError'],
  ['an answer that is no Response', '/rpc/value', 'TypeError'],
  ['a body that fails after the headers went out', '/rpc/cut', 'RangeError'],
])('it prints one log line and nothing of its own for %s', async (_name, path, error) => {
  const ctx = setupTest();

  const server = await start([process.execPath], {
    args: [join(import.meta.dir, 'test-utils', 'run-faulty-server.ts'), ctx.socketPath, ctx.webDir],

    // the setting that turned on Bun's error page
    env: { NODE_ENV: 'development' },
    ready: { stdout: /"event":"test\.serving"/u },
  });

  const answer = await toSettledResult(readRawPath(server.port, path));

  await server.stop();

  const answered = JSON.stringify(answer);

  expect({ isLeaked: answered.includes('marrowfat'), output: server.output() }).toStrictEqual({
    isLeaked: false,
    output: [
      '{"time":"1970-01-01T00:00:00.000Z","event":"test.serving"}\n',
      `{"time":"1970-01-01T00:00:00.000Z","event":"web.request_failed","level":"error","error":"${error}"}\n`,
    ].join(''),
  });
});

test('it prints one log line and nothing of its own for a connection that throws, and closes it with 1011', async () => {
  const ctx = setupTest();

  const server = await start([process.execPath], {
    args: [join(import.meta.dir, 'test-utils', 'run-faulty-server.ts'), ctx.socketPath, ctx.webDir],
    ready: { stdout: /"event":"test\.serving"/u },
  });

  const socket = new WebSocket(`ws://127.0.0.1:${String(server.port)}/rpc/connect/beds.watch`);

  const closed = Promise.withResolvers<number>();

  socket.addEventListener('message', () => {
    socket.send('marrowfat');
  });

  socket.addEventListener('close', (event) => {
    closed.resolve(event.code);
  });

  const code = await closed.promise;

  await server.stop();

  expect({ code, output: server.output() }).toStrictEqual({
    code: 1011,
    output: [
      '{"time":"1970-01-01T00:00:00.000Z","event":"test.serving"}\n',
      '{"time":"1970-01-01T00:00:00.000Z","event":"web.request_failed","level":"error","error":"RangeError"}\n',
    ].join(''),
  });
});

// Linux answers on all of 127.0.0.0/8, so only a server bound to a wider address takes a connection
// to 127.0.0.2.
test('it listens on the address it is given alone', async () => {
  const ctx = setupTest();

  const open = await ctx.open();

  const answers = await Promise.all([
    connectToPort('127.0.0.1', open.port),
    connectToPort('127.0.0.2', open.port),
  ]);

  expect(answers).toStrictEqual(['connected', 'ECONNREFUSED']);
});

test('it opens the host socket alone when it has no address to listen on', async () => {
  const ctx = setupTest();

  const open = await ctx.open({ listen: null });
  const health = await ctx.host.health({});

  expect({ port: open.listening.port, health }).toStrictEqual({
    port: null,
    health: { status: 'unready', parts: [] },
  });
});

test('it opens the socket to the user who runs it alone, even when new files are open to all', async () => {
  const ctx = setupTest();
  const umask = process.umask(0);

  onTestFinished(() => {
    process.umask(umask);
  });

  await ctx.open();

  expect(lstatSync(ctx.socketPath).mode & 0o777).toBe(0o600);
});

test('it refuses while another listens on the socket and never answers, and leaves the socket there', async () => {
  const ctx = setupTest();
  const silent = Bun.listen({ unix: ctx.socketPath, socket: { data: () => void 0 } });

  onTestFinished(() => {
    silent.stop(true);
  });

  const second = await ctx.serve();

  expect({ second, isThere: existsSync(ctx.socketPath) }).toStrictEqual({
    second: {
      kind: 'refused',
      reason: 'already-running',
      detail: `a nixie runs on this data, and listens at ${ctx.socketPath}; stop it first`,
    },
    isThere: true,
  });
});

test('it lets one of two that start at once serve, and refuses the other', async () => {
  const ctx = setupTest();

  ctx.leaveSocket();

  const starts = await Promise.all([ctx.serve(), ctx.serve()]);
  const health = await ctx.host.health({});

  for (const started of starts) {
    if (started.kind === 'serving') {
      await started.listening.stop();
    }
  }

  expect({ kinds: starts.map((started) => started.kind).toSorted(), health }).toStrictEqual({
    kinds: ['refused', 'serving'],
    health: { status: 'unready', parts: [] },
  });
});

test('it takes over the socket that a killed nixie left', async () => {
  const ctx = setupTest();

  ctx.leaveSocket();

  await ctx.open();

  const health = await ctx.host.health({});

  expect(health).toStrictEqual({ status: 'unready', parts: [] });
});

test('it refuses a folder at the path of the socket, and leaves it there', async () => {
  const ctx = setupTest();

  mkdirSync(ctx.socketPath);

  const served = await ctx.serve();

  expect({ served, isThere: existsSync(ctx.socketPath) }).toStrictEqual({
    served: {
      kind: 'refused',
      reason: 'host-socket',
      detail: expect.stringContaining(ctx.socketPath),
    },
    isThere: true,
  });
});

test('it refuses a regular file at the path of the socket, and leaves it as it was', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.socketPath, 'sow the peas');

  const served = await ctx.serve();

  expect({ served, text: readFileSync(ctx.socketPath, 'utf8') }).toStrictEqual({
    served: {
      kind: 'refused',
      reason: 'host-socket',
      detail: expect.stringContaining(ctx.socketPath),
    },
    text: 'sow the peas',
  });
});

test('it stops listening on the socket when another start holds the lock and hangs', async () => {
  const ctx = setupTest();

  const open = await ctx.open();

  const gate = Promise.withResolvers<void>();
  const holding = withFileLock(`${ctx.socketPath}.lock`, () => gate.promise);

  const refused = await ctx.serve();

  await open.listening.stop();

  gate.resolve();

  await holding;

  const next = await ctx.open();
  const health = await ctx.host.health({});

  expect({ refused, next: next.port, health }).toStrictEqual({
    refused: {
      kind: 'refused',
      reason: 'already-running',
      detail: expect.stringContaining(ctx.socketPath),
    },
    next: expect.any(Number),
    health: { status: 'unready', parts: [] },
  });
});

test('it refuses a port that is taken, and leaves no socket', async () => {
  const ctx = setupTest();
  const taken = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('taken') });

  onTestFinished(async () => {
    await taken.stop(true);
  });

  const port = taken.port ?? 0;

  const served = await ctx.serve({ listen: { hostname: '127.0.0.1', port } });

  expect({ served, isThere: existsSync(ctx.socketPath) }).toStrictEqual({
    served: {
      kind: 'refused',
      reason: 'port',
      detail: expect.stringContaining(`port ${String(port)}: `),
    },
    isThere: false,
  });
});

test('it ends the feeds and refuses each new request, while one under way still gets its answer', async () => {
  const ctx = setupTest();

  const open = await ctx.open();

  const reached = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  open.listening.attach({
    ...ctx.parts,
    web: {
      ...ctx.parts.web,
      answerRequest: async () => {
        reached.resolve();

        await gate.promise;

        return new Response('watered');
      },
    },
  });

  const underWay = open.read('/rpc/act');

  await reached.promise;

  open.listening.endRequests();

  const late = await open.read('/rpc/act');
  const ready = await open.read('/health/ready');
  const command = await toSettledResult(ctx.host.backup({ folder: '/garden' }));

  gate.resolve();

  const answer = await underWay;

  expect({
    ends: ctx.ends.count,
    late: late.status,
    ready: ready.status,
    command,
    answer: answer.body,
  }).toStrictEqual({
    ends: 1,
    late: 503,
    ready: 503,
    command: { status: 'rejected', reason: expect.objectContaining({ code: 'STARTING' }) },
    answer: 'watered',
  });
});

test('it lets an answer under way leave before it closes the port and the socket', async () => {
  const ctx = setupTest();

  const open = await ctx.open();

  const reached = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  open.listening.attach({
    ...ctx.parts,
    web: {
      ...ctx.parts.web,
      answerRequest: async () => {
        reached.resolve();

        await gate.promise;

        return new Response('watered');
      },
    },
  });

  const underWay = open.read('/rpc/act');

  await reached.promise;

  const stopping = open.listening.stop();

  gate.resolve();

  const answer = await underWay;

  await stopping;

  expect({
    answer: answer.body,
    port: await connectToPort('127.0.0.1', open.port),
    socket: existsSync(ctx.socketPath),
  }).toStrictEqual({ answer: 'watered', port: 'ECONNREFUSED', socket: false });
});

test('it cuts an answer that a client never finishes reading, a second into its stop', async () => {
  const ctx = setupTest();

  const open = await ctx.open();

  const reached = Promise.withResolvers<void>();

  open.listening.attach({
    ...ctx.parts,
    web: {
      ...ctx.parts.web,
      answerRequest: () => {
        reached.resolve();

        return new Promise<never>(() => {});
      },
    },
  });

  const underWay = toSettledResult(open.read('/rpc/act'));

  await reached.promise;

  const stopping = open.listening.stop();

  ctx.clock.advance(1000);

  await stopping;

  const answer = await underWay;

  expect(answer.status).toBe('rejected');
});

test('it carries a connection both ways, answers its pings, and closes it with the code it is given', async () => {
  const ctx = setupTest();

  const open = await ctx.open();

  open.listening.attach(ctx.parts);

  const socket = new WebSocket(`ws://127.0.0.1:${String(open.port)}/rpc/connect/beds.watch`);

  const heard: unknown[] = [];
  const closed = Promise.withResolvers<number>();

  socket.binaryType = 'arraybuffer';

  socket.addEventListener('message', (event) => {
    const message: unknown =
      event.data instanceof ArrayBuffer ? new Uint8Array(event.data) : event.data;

    heard.push(message);
  });

  socket.addEventListener('close', (event) => {
    closed.resolve(event.code);
  });

  await waitFor(() => {
    expect(heard).toStrictEqual(['open', new Uint8Array([7])]);
  });

  socket.send('close');

  const code = await closed.promise;

  expect({ code, last: heard.at(-1), sockets: ctx.ends.sockets }).toStrictEqual({
    code: 4408,
    last: 'close',
    sockets: 1,
  });
});

test('it closes a connection that sends a message longer than 1 MiB', async () => {
  const ctx = setupTest();

  const open = await ctx.open();

  open.listening.attach(ctx.parts);

  const socket = new WebSocket(`ws://127.0.0.1:${String(open.port)}/rpc/connect/beds.watch`);

  const closed = Promise.withResolvers<number>();

  socket.addEventListener('open', () => {
    socket.send(new Uint8Array(1024 * 1024 + 1));
  });

  socket.addEventListener('close', (event) => {
    closed.resolve(event.code);
  });

  const code = await closed.promise;

  expect({ code, sockets: ctx.ends.sockets }).toStrictEqual({ code: 1009, sockets: 1 });
});
