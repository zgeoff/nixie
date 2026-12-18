import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EVENTS_OWNER, KEY_TABLES } from '@heynixie/events';
import type { OwnerSchema } from '@heynixie/storage';
import { COPY_FILES, openSqliteStore, restoreStoreCopy } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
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

  await ctx.writeCopy(3000);

  const storePath = join(ctx.folder, 'restored.db');

  const restored = await restoreStoreCopy({
    dataPath: join(ctx.copyFolder, COPY_FILES.data),
    apartPath: join(ctx.copyFolder, COPY_FILES.apart),
    apart: KEY_TABLES,
    storePath,
  });

  expect({
    files: readdirSync(ctx.copyFolder).toSorted(),
    copies: readdirSync(ctx.folder).filter((name) => name.includes('before-upgrade')),
    restored: restored.kind,
    isRestored: existsSync(storePath),
  }).toStrictEqual({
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
