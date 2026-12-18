import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EVENTS_OWNER, KEY_TABLES } from '@heynixie/events';
import type { OwnerSchema } from '@heynixie/storage';
import { COPY_FILES, openSqliteStore, restoreStoreCopy } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { endUpgrade, writeUpgradeCopy } from './write-upgrade-copy.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-upgrade-'));
  const dataPath = join(folder, 'nixie.db');

  const opened = await openSqliteStore(dataPath, { onCommitHookError: () => {} });

  invariant(opened.kind === 'opened', 'the store opened');

  const store = opened.store;

  onTestFinished(async () => {
    await store.close();

    rmSync(folder, { recursive: true, force: true });
  });

  await store.runMigrations([EVENTS_OWNER], 1000);

  const writeCopy = (atMs: number) =>
    writeUpgradeCopy(store, {
      dataPath,
      clock: { now: () => atMs, sleep: () => Promise.resolve() },
    });

  const shed: OwnerSchema = {
    name: 'shed',
    migrations: [
      {
        name: 'create-rows',
        up: (db) => db.schema.createTable('shed_rows').addColumn('id', 'text').execute(),
      },
    ],
  };

  const copyFolder = `${dataPath}.before-upgrade`;

  return {
    folder,
    dataPath,
    copyFolder,
    writeCopy,
    changeStore: () => store.runMigrations([EVENTS_OWNER, shed], 2000),

    // Whether the copy was taken after the store changed, read from a store it restores.
    readIsCopyChanged: async (name: string) => {
      const storePath = join(folder, name);

      await restoreStoreCopy({
        dataPath: join(copyFolder, COPY_FILES.data),
        apartPath: join(copyFolder, COPY_FILES.apart),
        apart: KEY_TABLES,
        storePath,
      });

      const restored = await openSqliteStore(storePath, { onCommitHookError: () => {} });

      invariant(restored.kind === 'opened', 'the copy opened');

      const pending = await restored.store.readPendingMigrations([EVENTS_OWNER, shed]);

      await restored.store.close();

      return pending === 0;
    },
  };
}

test('it keeps one copy beside the store, taken before the latest upgrade, that restores', async () => {
  const ctx = await setupTest();

  await ctx.writeCopy(2000);

  endUpgrade(ctx.dataPath);

  const afterStart = readdirSync(ctx.copyFolder);

  await ctx.writeCopy(3000);

  const storePath = join(ctx.folder, 'restored.db');

  const restored = await restoreStoreCopy({
    dataPath: join(ctx.copyFolder, COPY_FILES.data),
    apartPath: join(ctx.copyFolder, COPY_FILES.apart),
    apart: KEY_TABLES,
    storePath,
  });

  expect({
    afterStart,
    files: readdirSync(ctx.copyFolder).toSorted(),
    copies: readdirSync(ctx.folder).filter((name) => name.includes('before-upgrade')),
    restored: restored.kind,
    isRestored: existsSync(storePath),
  }).toStrictEqual({
    afterStart: ['nixie.db'],
    files: ['keys.db', 'nixie.db'],
    copies: ['nixie.db.before-upgrade'],
    restored: 'joined',
    isRestored: true,
  });
});

test('it keeps the copy of the last working version while starts on the new one fail', async () => {
  const ctx = await setupTest();

  // The kernel's tables change and a feature's fail, then nixie starts again by itself.
  await ctx.writeCopy(2000);
  await ctx.changeStore();
  await ctx.writeCopy(3000);
  await ctx.writeCopy(4000);

  const whileFailing = await ctx.readIsCopyChanged('failing.db');

  endUpgrade(ctx.dataPath);

  await ctx.writeCopy(5000);

  const nextUpgrade = await ctx.readIsCopyChanged('next.db');

  expect({ whileFailing, nextUpgrade }).toStrictEqual({ whileFailing: false, nextUpgrade: true });
});

test('it removes the keys at the next start when a kill came just after the mark went', async () => {
  const ctx = await setupTest();

  const folder = join(ctx.folder, 'app');

  mkdirSync(folder);

  const config = { ...(await writeInstalledStore(folder)), zone: 'UTC' };

  const opened = await openSqliteStore(config.dataPath, { onCommitHookError: () => {} });

  invariant(opened.kind === 'opened', 'the installed store opened');

  await writeUpgradeCopy(opened.store, { dataPath: config.dataPath, clock: systemClock });

  await opened.store.close();

  // What the kill left on disk: no mark, and both files of the copy.
  rmSync(`${config.dataPath}.upgrading`);

  const before = readdirSync(`${config.dataPath}.before-upgrade`).toSorted();

  const started = await startNixieHost(config, {
    clock: systemClock,
    ids: systemIDs,
    onCommitHookError: () => {},
  });

  invariant(started.kind === 'started', 'nixie started again');

  await started.nixie.stop();

  const after = readdirSync(`${config.dataPath}.before-upgrade`);

  expect({ before, after }).toStrictEqual({ before: ['keys.db', 'nixie.db'], after: ['nixie.db'] });
});
