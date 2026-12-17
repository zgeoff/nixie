import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SandboxSpec } from '@heynixie/sandbox';
import { updateEnv } from '@zgeoff/testing';
import { setupProcessSandboxes } from './setup-process-sandboxes.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'process-sandboxes-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  // a folder of the test's own, so another process's sandboxes never count here
  updateEnv('TMPDIR', folder);

  const socketPath = join(folder, 'target.sock');
  const asked: string[] = [];

  const target = Bun.serve({
    unix: socketPath,
    fetch: (request) => {
      asked.push(new URL(request.url).pathname);

      return new Response('from the target');
    },
  });

  onTestFinished(() => target.stop(true));

  const spec: SandboxSpec = {
    image: 'unused',
    owner: 'greenhouse',
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 1024 },
    toolRoute: true,
  };

  return {
    asked,
    spec,
    sandboxes: setupProcessSandboxes(() => ({ path: socketPath })),
    readFolders: async () => {
      const names = await readdir(folder);

      return names.filter((name) => name.startsWith('nixie-process-sandbox-'));
    },
  };
}

test('it runs a copied script whose requests reach the tool target and nothing else', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.sandboxes.create(ctx.spec);

  // each message is a frame: its length in 4 bytes, then its text
  const script = `
    for (const url of ['http://127.0.0.1:8901/route', 'http://127.0.0.1:8902/elsewhere']) {
      const text = await fetch(url).then((response) => response.text(), (error) => error.message);
      const length = Buffer.alloc(4);
      length.writeUInt32BE(Buffer.byteLength(text));
      process.stdout.write(Buffer.concat([length, Buffer.from(text)]));
    }
  `;

  await sandbox.copyIn([{ path: '/tmp/ask.js', content: new TextEncoder().encode(script) }]);

  const stream = await sandbox.spawn({
    argv: ['bun', '/tmp/ask.js'],
    env: { PATH: '/usr/bin:/bin' },
    maxMessageBytes: 1024,
  });

  const messages = await Array.fromAsync(stream.messages, (bytes) =>
    new TextDecoder().decode(bytes),
  );

  expect({ messages, asked: ctx.asked }).toStrictEqual({
    messages: ['from the target', 'the sandbox has no route to http://127.0.0.1:8902/elsewhere'],
    asked: ['/route'],
  });
});

test('it stops a spawned process with SIGTERM', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.sandboxes.create(ctx.spec);

  const stream = await sandbox.spawn({
    argv: ['sleep', '60'],
    env: { PATH: '/usr/bin:/bin' },
    maxMessageBytes: 1024,
  });

  const exit = await stream.stop();

  expect(exit).toMatchObject({ code: null, signal: 'SIGTERM' });
});

test("it ends an owner's processes and removes its folders when the owner is removed, and no other's", async () => {
  const ctx = await setupTest();
  const left = await ctx.sandboxes.create(ctx.spec);

  await ctx.sandboxes.create({ ...ctx.spec, owner: 'orchard' });

  const stream = await left.spawn({
    argv: ['sleep', '60'],
    env: { PATH: '/usr/bin:/bin' },
    maxMessageBytes: 1024,
  });

  const removed = await ctx.sandboxes.removeOwned('greenhouse');
  const exit = await stream.exit;
  const folders = await ctx.readFolders();

  expect({ removed, signal: exit.signal, folders: folders.length }).toStrictEqual({
    removed: 1,
    signal: 'SIGTERM',
    folders: 1,
  });
});
