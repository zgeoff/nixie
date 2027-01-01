import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { copyFileSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { registerTestCleanup } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { openWriterLock } from '../open-writer-lock.ts';
import { seedIncompatibleRevision } from '../test-utils/seed-incompatible-revision.ts';
import { BARN_ROOT_KEY, startBarnHost } from '../test-utils/start-barn-host.ts';
import { throwHookFailure } from '../test-utils/throw-hook-failure.ts';
import { openInstalledStore } from './open-installed-store.ts';

function setupTest() {
  const folder = createTempDir('installed-store').path;
  const files = { dataPath: join(folder, 'garden.db'), rootKeyPath: join(folder, 'root.key') };

  return {
    files,
    listFiles: () => readdirSync(folder).toSorted(),
    readFolderChange: () => statSync(folder, { bigint: true }).mtimeNs,
    install: async () => {
      const host = await startBarnHost({
        path: files.dataPath,
        atMs: 1000,
        retry: { kind: 'never' },
        post: () => Promise.resolve('posted'),
      });

      await host.stop();

      writeFileSync(files.rootKeyPath, BARN_ROOT_KEY);
    },
    open: async (dataPath = files.dataPath) => {
      const opened = await openInstalledStore(
        { ...files, dataPath },
        { log: throwHookFailure, features: [], roles: { owner: 'Owner' } },
      );

      if (opened.kind === 'opened') {
        registerTestCleanup(() => opened.store.close());

        return { kind: opened.kind };
      }

      return opened;
    },
  };
}

test('it refuses a database with no revision ledger without taking a lock or creating a log', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.files.rootKeyPath, BARN_ROOT_KEY);

  {
    using db = new Database(ctx.files.dataPath, { create: true });

    db.run('create table leaves (name text)');
  }

  const before = readFileSync(ctx.files.dataPath);
  const files = ctx.listFiles();

  const result = await ctx.open();

  expect({
    result,
    unchanged: readFileSync(ctx.files.dataPath).equals(before),
    files: ctx.listFiles(),
  }).toStrictEqual({
    result: {
      kind: 'refused',
      reason: 'store-unreadable',
      detail: expect.stringMatching(/release.*convert a copy offline/u),
    },
    unchanged: true,
    files,
  });
});

test('it refuses a busy writer before staging a copy of its pending changes', async () => {
  const ctx = setupTest();

  await ctx.install();

  const lock = openWriterLock(ctx.files.dataPath);

  invariant(lock.kind === 'held', 'the writer took the lock');
  registerTestCleanup(lock.release);

  using db = new Database(ctx.files.dataPath);

  seedIncompatibleRevision(db);

  const before = ctx.readFolderChange();

  const result = await ctx.open();

  expect(result).toMatchObject({ kind: 'refused', reason: 'store-locked' });
  expect(ctx.readFolderChange()).toBe(before);
});

test('it sees an incompatible revision in the log without writing a lock or shared memory', async () => {
  const ctx = setupTest();

  await ctx.install();

  const path = ctx.files.dataPath;
  const stopped = `${path}.stopped`;

  {
    using db = new Database(path);

    seedIncompatibleRevision(db);
    copyFileSync(path, stopped);
    copyFileSync(`${path}-wal`, `${stopped}-wal`);
  }

  const before = readFileSync(stopped);
  const log = readFileSync(`${stopped}-wal`);
  const files = ctx.listFiles();

  const result = await ctx.open(stopped);

  expect({
    result,
    storeKept: readFileSync(stopped).equals(before),
    logKept: readFileSync(`${stopped}-wal`).equals(log),
    files: ctx.listFiles(),
  }).toStrictEqual({
    result: {
      kind: 'refused',
      reason: 'store-unreadable',
      detail: expect.stringMatching(/release.*convert a copy offline/u),
    },
    storeKept: true,
    logKept: true,
    files,
  });
});
