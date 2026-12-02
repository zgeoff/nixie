import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startSocketProxy } from '@heynixie/egress/address';
import { runComputerGuest } from '@heynixie/wire/computer';
import { removeStaleFiles } from './remove-stale-files';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'remove-stale-files-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return { folder };
}

test('it removes a file and a dangling link, and keeps what it was not given', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.folder, 'lock'), '1234');
  await writeFile(join(ctx.folder, 'keep'), 'data');
  await symlink(join(ctx.folder, 'gone', 'target'), join(ctx.folder, 'link'));
  await removeStaleFiles([join(ctx.folder, 'lock'), join(ctx.folder, 'link')]);

  const left = await readdir(ctx.folder);

  expect(left).toStrictEqual(['keep']);
});

test('it accepts a path that is not there', async () => {
  const ctx = await setupTest();

  await removeStaleFiles([join(ctx.folder, 'missing')]);

  const left = await readdir(ctx.folder);

  expect(left).toStrictEqual([]);
});

test('it lets a second guest reach its first frame over the files that the first guest left', async () => {
  const ctx = await setupTest();

  const proxySocketPath = join(ctx.folder, 'proxy.sock');
  const vncSocketPath = join(ctx.folder, 'vnc.sock');

  // A guest that a sleep or a time limit ended: its process is gone, and its files are not.
  await writeFile(vncSocketPath, '');

  const ended = Bun.spawnSync([
    process.execPath,
    '-e',
    `require('node:net').createServer().listen(${JSON.stringify(proxySocketPath)}, () => process.exit(0))`,
  ]);

  expect(ended.exitCode).toBe(0);

  // the start-up steps of the guest that touch those files, up to its first frame
  await removeStaleFiles([vncSocketPath]);

  const proxy = await startSocketProxy(
    {
      canTunnel: false,
      checkAddress: () => true,
      resolveHost: () => Promise.resolve(['127.0.0.1']),
      scanURL: () => Promise.resolve(),
      scanText: () => Promise.resolve(),
    },
    proxySocketPath,
  );

  onTestFinished(() => proxy.stop());

  const input = new TransformStream<Uint8Array, Uint8Array>();

  const firstFrame = Promise.withResolvers<number>();

  const running = runComputerGuest(
    {
      input: input.readable,
      write: (bytes) => {
        firstFrame.resolve(bytes.byteLength);

        return Promise.resolve();
      },
    },
    () => Promise.reject(new Error('no request arrives')),
    1_000_000,
    {
      onReady: (asks) => {
        // the input closes before any answer comes, which rejects the ask
        void Promise.allSettled([asks.askScan('https://example.test/')]);
      },
    },
  );

  const firstFrameBytes = await firstFrame.promise;

  await input.writable.close();

  await running;

  expect(firstFrameBytes).toBeGreaterThan(0);
});
