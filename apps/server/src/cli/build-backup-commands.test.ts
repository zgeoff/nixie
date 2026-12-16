import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claimBackupLock, localDataStorage, pendingRestoreSchema } from '@heynixie/log/storage';
import { startTestWriter } from '@heynixie/log/test-utils';
import { buildWorkTracker } from '@heynixie/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import type { CrashHarness } from '../server/join-crash-harness';
import { writeBootFiles } from '../test-utils/write-boot-files';
import { runCLI } from './run-cli';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-backup-cli-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  return {
    directory,
    io: {
      clock: createFakeClock({ startMs: 1_700_000_000_000 }),
      log: mock(),
      print: mock(),
      waitForSignal: () => Promise.withResolvers<string>().promise,
    },
  };
}

test('it backs up the data of a running server into the directory it names, and prints each copy', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  const writer = await startTestWriter({ dataDir: files.dataDir });

  onTestFinished(() => writer.stop());

  const target = join(ctx.directory, 'backup');

  const exitCode = await runCLI(['backup', '--to', target, '--config', files.configPath], ctx.io);
  const copies = await readdir(target);

  expect(exitCode).toBe(0);

  expect(ctx.io.print.mock.calls).toStrictEqual([
    ['copied nixie.db'],
    ['copied keys.db'],
    [`nixie backed up nixie.db and keys.db into ${target} in 1 copy`],
  ]);

  expect(copies).toIncludeSameMembers(['nixie.db', 'keys.db']);
});

test('it refuses a backup while a restore holds the data directory, and exits 1', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  const writer = await startTestWriter({ dataDir: files.dataDir });

  onTestFinished(() => writer.stop());

  const restore = await claimBackupLock(localDataStorage, files.dataDir, 'exclusive');

  invariant(restore);

  onTestFinished(() => {
    restore.release();
  });

  const target = join(ctx.directory, 'backup');

  const exitCode = await runCLI(['backup', '--to', target, '--config', files.configPath], ctx.io);

  expect(exitCode).toBe(1);

  expect(ctx.io.print).toHaveBeenCalledExactlyOnceWith(
    `a restore runs on the data directory ${files.dataDir}, so nixie backs up nothing`,
  );
});

test('it refuses a restore while a backup reads the data directory, and exits 1', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  const backup = await claimBackupLock(localDataStorage, files.dataDir, 'shared');

  invariant(backup);

  onTestFinished(() => {
    backup.release();
  });

  const target = join(ctx.directory, 'backup');

  await mkdir(target);

  const exitCode = await runCLI(
    ['restore', '--from', target, '--yes', '--config', files.configPath],
    ctx.io,
  );

  expect(exitCode).toBe(1);

  expect(ctx.io.print).toHaveBeenCalledExactlyOnceWith(
    `a backup runs on the data directory ${files.dataDir}, so nixie restores nothing`,
  );
});

test('it refuses a restore while a server runs on the data directory', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  const writer = await startTestWriter({ dataDir: files.dataDir });

  onTestFinished(() => writer.stop());

  const target = join(ctx.directory, 'backup');

  await mkdir(target);

  const exitCode = await runCLI(
    ['restore', '--from', target, '--yes', '--config', files.configPath],
    ctx.io,
  );

  expect(exitCode).toBe(1);

  expect(ctx.io.print).toHaveBeenCalledExactlyOnceWith(
    'nixie restore runs only while the server is stopped, and another nixie process holds the data directory',
  );
});

test('it refuses a restore without --yes, and says the data written since the backup is lost', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  const exitCode = await runCLI(
    ['restore', '--from', '/backup/nixie', '--config', files.configPath],
    ctx.io,
  );

  expect(exitCode).toBe(2);

  expect(ctx.io.print).toHaveBeenCalledExactlyOnceWith(
    'A restore replaces nixie.db and keys.db in the data directory with the backup, and the data written since the backup is lost.\nRun nixie restore --from /backup/nixie --yes to restore.',
  );
});

test('it refuses a restore that names no directory', async () => {
  const ctx = await setupTest();
  const exitCode = await runCLI(['restore', '--yes'], ctx.io);

  expect(exitCode).toBe(2);

  expect(ctx.io.print).toHaveBeenCalledExactlyOnceWith(
    'nixie restore takes --from <directory>, a directory that nixie backup wrote',
  );
});

test('it refuses a backup that names no directory', async () => {
  const ctx = await setupTest();
  const exitCode = await runCLI(['backup'], ctx.io);

  expect(exitCode).toBe(2);

  expect(ctx.io.print).toHaveBeenCalledExactlyOnceWith(
    'nixie backup takes --to <directory>, a new directory to copy the data into',
  );
});

test('it stamps a restore with the time of the clock main passes', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  const writer = await startTestWriter({ dataDir: files.dataDir });

  const target = join(ctx.directory, 'backup');

  await runCLI(['backup', '--to', target, '--config', files.configPath], ctx.io);

  await writer.stop();

  const exitCode = await runCLI(
    ['restore', '--from', target, '--yes', '--config', files.configPath],
    ctx.io,
  );

  const marker: unknown = await Bun.file(join(files.dataDir, 'restore-incomplete')).json();

  expect({ exitCode, restoredAt: pendingRestoreSchema.parse(marker).restoredAt }).toStrictEqual({
    exitCode: 0,
    restoredAt: 1_700_000_000_000,
  });
});

test("it stamps a restore with the time of the crash harness's clock when a harness runs nixie", async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  const writer = await startTestWriter({ dataDir: files.dataDir });

  const target = join(ctx.directory, 'backup');

  await runCLI(['backup', '--to', target, '--config', files.configPath], ctx.io);

  await writer.stop();

  const harness: CrashHarness = {
    link: {
      clock: createFakeClock({ startMs: 1_800_000_000_000 }),
      workTracker: buildWorkTracker(),
      waitAtFaultPoint: () => Promise.resolve(),
      registerOperation: () => {},
      sendReady: () => {},
    },
    providerURL: 'http://127.0.0.1:9',
    atcURL: null,
    fetchArgv: null,
    googleURL: null,
    googleAPI: null,
    loopGuest: null,
    loopGuestArgv: null,
    stopDescendants: () => {},
  };

  const exitCode = await runCLI(
    ['restore', '--from', target, '--yes', '--config', files.configPath],
    { log: ctx.io.log, print: ctx.io.print, waitForSignal: ctx.io.waitForSignal, harness },
  );

  const marker: unknown = await Bun.file(join(files.dataDir, 'restore-incomplete')).json();

  expect({ exitCode, restoredAt: pendingRestoreSchema.parse(marker).restoredAt }).toStrictEqual({
    exitCode: 0,
    restoredAt: 1_800_000_000_000,
  });
});
