import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GUEST_TOOL_PORT } from '@heynixie/sandbox';
import { waitFor } from '@zgeoff/testing';
import { TEST_IMAGE } from '../test-utils/constants.ts';
import { setupTestSandboxes } from '../test-utils/setup-test-sandboxes.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'sandbox-docker-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const socketPath = join(folder, 'tools.sock');

  const sandboxes = await setupTestSandboxes(() => ({ path: socketPath }));

  const decoder = new TextDecoder();

  const createSandbox = (toolRoute: boolean) =>
    sandboxes.create({
      image: TEST_IMAGE,
      owner: 'sandbox-docker-test',
      limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 },
      toolRoute,
    });

  return {
    sandboxes,
    socketPath,
    createSandbox,

    // whether a live process runs sleep 301, the child that a stop must reach
    findChildScript: String.raw`for p in /proc/[0-9]*; do [ "$(tr "\0" " " < $p/cmdline 2>/dev/null)" = "sleep 301 " ] && [ "$(cut -d" " -f3 $p/stat)" != Z ] && exit 0; done; exit 1`,
    serveTools: (fetch: (request: Request) => Response | Promise<Response>) => {
      const server = Bun.serve({ unix: socketPath, fetch });

      onTestFinished(() => server.stop(true));
    },
    runText: async (
      sandbox: Awaited<ReturnType<typeof createSandbox>>,
      argv: readonly string[],
    ) => {
      const result = await sandbox.exec({ argv });

      return {
        code: result.code,
        stdout: decoder.decode(result.stdout.bytes).trim(),
        stderr: decoder.decode(result.stderr.bytes).trim(),
      };
    },
  };
}

test('it runs a command as nobody, with only a loopback interface and a read-only root', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.createSandbox(false);

  const result = await ctx.runText(sandbox, [
    'sh',
    '-c',
    'id -u; ls /sys/class/net; touch /etc/garden 2>/dev/null || echo read-only',
  ]);

  expect(result).toStrictEqual({ code: 0, stdout: '65534\nlo\nread-only', stderr: '' });
});

test('it copies a file in, and back out after the guest changed it', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.createSandbox(false);

  await sandbox.copyIn([
    { path: '/tmp/work/seeds.txt', content: new TextEncoder().encode('peas') },
  ]);

  await sandbox.exec({ argv: ['sh', '-c', 'echo " and beans" >> /tmp/work/seeds.txt'] });

  const [copied] = await sandbox.copyOut(['/tmp/work/seeds.txt']);

  expect(new TextDecoder().decode(copied?.content)).toBe('peas and beans\n');
});

test('it lists every file under a directory, relative to it, within the depth bound', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.createSandbox(false);

  await sandbox.exec({
    argv: [
      'sh',
      '-c',
      'mkdir -p /tmp/out/charts/deep && touch /tmp/out/a.csv /tmp/out/charts/b.png /tmp/out/charts/deep/c.txt',
    ],
  });

  const [all, shallow, missing] = await Promise.all([
    sandbox.readFilePaths('/tmp/out'),
    sandbox.readFilePaths('/tmp/out', { maxDepth: 2 }),
    sandbox.readFilePaths('/tmp/none'),
  ]);

  expect({ all: all.toSorted(), shallow: shallow.toSorted(), missing }).toStrictEqual({
    all: ['a.csv', 'charts/b.png', 'charts/deep/c.txt'],
    shallow: ['a.csv', 'charts/b.png'],
    missing: [],
  });
});

test('it refuses to copy out a guest path that climbs', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.createSandbox(false);

  await expect(sandbox.copyOut(['/tmp/../etc/passwd'])).rejects.toThrow(/must not climb/u);
});

test('it carries framed messages both ways on a spawn stream', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.createSandbox(false);
  const stream = await sandbox.spawn({ argv: ['cat'], maxMessageBytes: 64 });

  await stream.send(new TextEncoder().encode('seed'));

  const first = await stream.messages[Symbol.asyncIterator]().next();

  await stream.stop();

  const firstText =
    first.value instanceof Uint8Array ? new TextDecoder().decode(first.value) : null;

  expect(firstText).toBe('seed');
});

test('it stops a spawned process and every child in its group', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.createSandbox(false);

  const stream = await sandbox.spawn({
    argv: ['sh', '-c', 'sleep 301 & wait'],
    maxMessageBytes: 64,
  });

  await sandbox.exec({ argv: ['sh', '-c', `until ${ctx.findChildScript}; do sleep 0.05; done`] });

  const exit = await stream.stop();

  expect({ code: exit.code, signal: exit.signal }).toStrictEqual({ code: null, signal: 'SIGTERM' });

  // findChildScript exits 1 once no process runs the child
  await waitFor(async () => {
    const found = await ctx.runText(sandbox, ['sh', '-c', ctx.findChildScript]);

    expect(found.code).toBe(1);
  });
});

test('it reaches its own tool target through the tool route', async () => {
  const ctx = await setupTest();

  ctx.serveTools(
    async (request) =>
      new Response(`tools saw ${new URL(request.url).pathname} ${await request.text()}`),
  );

  const sandbox = await ctx.createSandbox(true);
  const route = await sandbox.toolRoute();

  const result = await ctx.runText(sandbox, [
    'bun',
    '-e',
    `const r = await fetch('${route?.url ?? ''}/v1/messages', { method: 'POST', body: 'plant peas' }); console.log(await r.text())`,
  ]);

  expect({ url: route?.url, result }).toStrictEqual({
    url: `http://127.0.0.1:${String(GUEST_TOOL_PORT)}`,
    result: { code: 0, stdout: 'tools saw /v1/messages plant peas', stderr: '' },
  });
});

test('it streams a long answer from the tool target in order', async () => {
  const ctx = await setupTest();

  const lines = Array.from({ length: 2000 }, (_, index) => `data: line ${String(index)}\n\n`).join(
    '',
  );

  ctx.serveTools(() => new Response(lines, { headers: { 'content-type': 'text/event-stream' } }));

  const sandbox = await ctx.createSandbox(true);

  const result = await ctx.runText(sandbox, [
    'bun',
    '-e',
    `const r = await fetch('http://127.0.0.1:${String(GUEST_TOOL_PORT)}/stream'); const t = await r.text(); console.log(t.length, t.endsWith('data: line 1999\\n\\n'))`,
  ]);

  expect(result.stdout).toBe(`${String(lines.length)} true`);
});

test('it gives a sandbox without the tool route no route and nothing listening', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.createSandbox(false);
  const route = await sandbox.toolRoute();

  const result = await ctx.runText(sandbox, [
    'bun',
    '-e',
    `await fetch('http://127.0.0.1:${String(GUEST_TOOL_PORT)}/').then(() => console.log('reached'), (e) => console.log(e.code))`,
  ]);

  expect({ route, stdout: result.stdout }).toStrictEqual({ route: null, stdout: 'ECONNREFUSED' });
});

test('it counts a memory kill when a guest process passes the memory limit', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.createSandbox(false);
  const before = await sandbox.readMemoryKills();

  await sandbox.exec({
    argv: [
      'bun',
      '-e',
      'const kept = []; while (true) kept.push(new Uint8Array(16 * 1024 * 1024).fill(1));',
    ],
  });

  const after = await sandbox.readMemoryKills();

  expect({ before, after }).toStrictEqual({
    before: { kind: 'count', kills: 0 },
    after: { kind: 'count', kills: 1 },
  });
});

test('it removes every sandbox of an owner that a stopped host left behind', async () => {
  const ctx = await setupTest();

  await ctx.sandboxes.adapter.create({
    image: TEST_IMAGE,
    owner: 'left-by-crash',
    limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 },
    toolRoute: false,
  });

  const removed = await ctx.sandboxes.adapter.removeOwned('left-by-crash');
  const again = await ctx.sandboxes.adapter.removeOwned('left-by-crash');

  expect({ removed, again }).toStrictEqual({ removed: 1, again: 0 });
});

test('it ends every process when destroyed, and a second destroy is no error', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.createSandbox(false);
  const stream = await sandbox.spawn({ argv: ['sleep', '300'], maxMessageBytes: 64 });

  await sandbox.destroy();

  const [exit] = await Promise.all([stream.exit, sandbox.destroy()]);

  expect(exit.code).not.toBe(0);
});

test('it removes a sandbox once when its destroy races the claim of its owner', async () => {
  const ctx = await setupTest();

  const sandbox = await ctx.sandboxes.adapter.create({
    image: TEST_IMAGE,
    owner: 'raced-by-claim',
    limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 },
    toolRoute: false,
  });

  const [destroyed, removed] = await Promise.allSettled([
    sandbox.destroy(),
    ctx.sandboxes.adapter.removeOwned('raced-by-claim'),
  ]);

  const left = Bun.spawnSync([
    'docker',
    'ps',
    '--all',
    '--quiet',
    '--filter',
    'label=nixie.sandbox.owner=raced-by-claim',
  ])
    .stdout.toString()
    .trim();

  expect({ destroyed, removed, left }).toStrictEqual({
    destroyed: { status: 'fulfilled', value: undefined },
    removed: { status: 'fulfilled', value: 1 },
    left: '',
  });
});
