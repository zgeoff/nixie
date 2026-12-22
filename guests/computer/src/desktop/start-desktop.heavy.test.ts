import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startSocketProxy } from '@heynixie/egress/address';
import { runComputerGuest } from '@heynixie/wire/computer';
import { ignoreRejection } from '@zgeoff/std';
import { startDesktop } from './start-desktop';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'start-desktop-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const locations = {
    display: ':99',
    vncSocketPath: join(folder, 'run', 'vnc.sock'),
    tmpFolder: join(folder, 'tmp'),
  };

  await mkdir(join(folder, 'run'), { recursive: true });
  await mkdir(join(folder, 'tmp', '.X11-unix'), { recursive: true });

  return { folder, locations };
}

test('it starts the desktop only after the files that the last guest left are gone', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.locations.vncSocketPath, '');
  await writeFile(join(ctx.folder, 'tmp', '.X99-lock'), '1234');
  await writeFile(join(ctx.folder, 'tmp', '.X11-unix', 'X99'), '');

  const seenAtStart: string[][][] = [];

  await startDesktop({
    locations: ctx.locations,
    processes: [],
    onDisplayExit: () => {},
    log: () => {},
    restoreFolder: () => Promise.resolve(),
    runProcesses: async () => {
      const left = await Promise.all([
        readdir(join(ctx.folder, 'run')),
        readdir(join(ctx.folder, 'tmp'), { recursive: true }),
      ]);

      seenAtStart.push(left);

      return { stop: () => {} };
    },
  });

  expect(seenAtStart).toStrictEqual([[[], ['.X11-unix']]]);
});

test('it lets a second guest reach its first frame over the files that the first guest left', async () => {
  const ctx = await setupTest();

  const proxySocketPath = join(ctx.folder, 'proxy.sock');

  // A guest that a sleep or a time limit ended: its process is gone, and its files are not.
  await writeFile(ctx.locations.vncSocketPath, '');
  await writeFile(join(ctx.folder, 'tmp', '.X99-lock'), '1234');

  const ended = Bun.spawnSync([
    process.execPath,
    '-e',
    `require('node:net').createServer().listen(${JSON.stringify(proxySocketPath)}, () => process.exit(0))`,
  ]);

  expect(ended.exitCode).toBe(0);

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

  await startDesktop({
    locations: ctx.locations,
    processes: [],
    onDisplayExit: () => {},
    log: () => {},
    restoreFolder: () => Promise.resolve(),
    runProcesses: () => Promise.resolve({ stop: () => {} }),
  });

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
        ignoreRejection(
          asks.askScan('https://example.test/'),
          'the input closes before any answer comes',
        );
      },
    },
  );

  const firstFrameBytes = await firstFrame.promise;

  await input.writable.close();

  await running;

  expect(firstFrameBytes).toBeGreaterThan(0);
});
