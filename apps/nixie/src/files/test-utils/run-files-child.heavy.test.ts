import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import {
  COPY_FILES,
  openSqliteStore,
  openWriterLock,
  restoreStoreCopy,
  writeStoreCopy,
} from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { runBackup } from '../../backup/run-backup.ts';
import { runRestore } from '../../backup/run-restore.ts';
import { writeMissingFiles } from '../../backup/write-missing-files.ts';
import { systemIDs } from '../../start/system-ids.ts';

function setupTest(storage: string) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-files-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // The child reads no root key, so a stand-in file gives the backup a key to leave out.
  writeFileSync(join(folder, 'root.key'), 'a root key');

  const spawn = (mode: string, holdAt: string) => {
    const child = Bun.spawn(
      ['bun', join(import.meta.dir, 'run-files-child.ts'), folder, storage, mode, holdAt],
      { stdout: 'pipe', stderr: 'inherit' },
    );

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    return child;
  };

  return {
    killAt: async (mode: string, moment: string) => {
      const child = spawn(mode, moment);

      const read = await child.stdout.pipeThrough(new TextDecoderStream()).getReader().read();

      child.kill('SIGKILL');

      await child.exited;

      return read.value?.trim() ?? 'nothing';
    },

    // Takes a copy of nixie.db as the kill left it, and restores the copy in its place.
    restoreCopy: async () => {
      const opened = await openSqliteStore(join(folder, 'nixie.db'), {
        onCommitHookError: (error) => {
          throw error;
        },
      });

      invariant(opened.kind === 'opened', `the killed store did not open: ${opened.kind}`);

      await writeStoreCopy(opened.store, {
        folder: join(folder, 'copy'),
        copyID: 'copy',
        takenAtMs: 1000,
        apart: KEY_TABLES,
        seqFrom: LOG_SEQ,
        lineID: crypto.randomUUID(),
      });

      await opened.store.close();

      for (const name of ['nixie.db', 'nixie.db-wal', 'nixie.db-shm']) {
        rmSync(join(folder, name), { force: true });
      }

      return restoreStoreCopy({
        dataPath: join(folder, 'copy', COPY_FILES.data),
        apartPath: join(folder, 'copy', COPY_FILES.apart),
        apart: KEY_TABLES,
        storePath: join(folder, 'nixie.db'),
        lineID: crypto.randomUUID(),
      });
    },

    // How many files the folder storage's folder holds.
    countBytes: () => readdirSync(join(folder, 'bytes')).length,

    // Runs nixie in a child through the mode, to its end.
    runThrough: async (mode: string) => {
      const exited = await spawn(mode, '').exited;

      invariant(exited === 0, `the ${mode} child exited ${String(exited)}`);
    },

    // Backs up the stopped nixie with the folder its bytes live in, as nixie backup does.
    backup: () =>
      runBackup({
        to: join(folder, 'saved'),
        dataPath: join(folder, 'nixie.db'),
        filesDir: join(folder, 'bytes'),
        rootKeyPath: join(folder, 'root.key'),
        socketPath: join(folder, 'no-nixie.sock'),
        send: fetch,
        print: () => {},
        hostDeadlineMs: 60_000,
        clock: systemClock,
        ids: systemIDs,
        writeCopy: writeStoreCopy,
        openStore: (path) => openSqliteStore(path, { onCommitHookError: () => {} }),
      }),

    // Restores that backup over the stopped nixie, as nixie restore --yes does.
    restore: () =>
      runRestore({
        from: join(folder, 'saved'),
        dataPath: join(folder, 'nixie.db'),
        filesDir: join(folder, 'bytes'),
        isConfirmed: true,
        print: () => {},
        clock: systemClock,
        ids: systemIDs,
        openLock: openWriterLock,
        openStore: openSqliteStore,
        writeCopy: writeStoreCopy,
        restoreCopy: restoreStoreCopy,
        copyFiles: COPY_FILES,
        writeMissingFiles,
        moveStore: renameSync,
      }),
    runToEnd: async () => {
      const printed = await new Response(spawn('end', '').stdout).text();

      const left: unknown = JSON.parse(printed);

      return left;
    },
  };
}

test.each([
  ['store', 'before-put', { left: 0, opened: [] }],
  ['store', 'after-put', { left: 0, opened: [] }],
  ['store', 'staged', { left: 0, opened: [] }],
  ['store', 'kept', { left: 1, opened: ['read'] }],
  ['folder', 'before-put', { left: 0, opened: [] }],
  ['folder', 'after-put', { left: 0, opened: [] }],
  ['folder', 'staged', { left: 0, opened: [] }],
  ['folder', 'kept', { left: 1, opened: ['read'] }],
])(
  'it keeps a whole file or none in the %s when nixie is killed while it saves, at %s',
  async (storage, moment, expected) => {
    const ctx = setupTest(storage);

    const reached = await ctx.killAt('paint', moment);
    const left = await ctx.runToEnd();

    expect({ reached, left }).toStrictEqual({ reached: `at ${moment}`, left: expected });
  },
);

test.each([
  ['store', 'before-remove'],
  ['store', 'after-remove'],
  ['folder', 'before-remove'],
  ['folder', 'after-remove'],
])(
  'it removes the bytes of a forgotten file from the %s when nixie is killed at %s',
  async (storage, moment) => {
    const ctx = setupTest(storage);

    const reached = await ctx.killAt('forget', moment);
    const left = await ctx.runToEnd();

    expect({ reached, left }).toStrictEqual({
      reached: `at ${moment}`,
      left: { left: 0, opened: [] },
    });
  },
);

test.each([
  { storage: 'folder', does: 'leaves to the nixie it was copied from', bytesLeft: 1 },
  { storage: 'store', does: 'removes from the restored store', bytesLeft: 0 },
])('it $does the bytes in the $storage of a file staged in a restored copy', async (row) => {
  const ctx = setupTest(row.storage);

  await ctx.killAt('paint', 'staged');

  const restored = await ctx.restoreCopy();
  const left = await ctx.runToEnd();

  expect({ restored: restored.kind, left }).toStrictEqual({
    restored: 'joined',
    left: { left: row.bytesLeft, opened: [] },
  });
});

test('it brings back the bytes of a file forgotten after the backup at the restore', async () => {
  const ctx = setupTest('folder');

  await ctx.runThrough('paint');
  await ctx.runThrough('paint');
  await ctx.backup();

  // Paints a third picture, which the backup lacks, then forgets the first.
  await ctx.runThrough('forget');

  const code = await ctx.restore();

  expect(code).toBe(0);
  expect(ctx.countBytes()).toBe(3);
});

test('it removes again the bytes a restore brought back of a file forgotten after the backup, and keeps the file forgotten', async () => {
  const ctx = setupTest('folder');

  await ctx.runThrough('paint');
  await ctx.runThrough('paint');
  await ctx.backup();

  // Paints a third picture, which the backup lacks, then forgets the first.
  await ctx.runThrough('forget');
  await ctx.restore();

  const end = await ctx.runToEnd();

  expect(end).toStrictEqual({ left: 2, opened: ['read'] });
});
