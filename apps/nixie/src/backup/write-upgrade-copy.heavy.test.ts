import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EVENTS_OWNER, KEY_TABLES } from '@heynixie/events';
import { COPY_FILES, openSqliteStore, restoreStoreCopy } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { writeUpgradeCopy } from './write-upgrade-copy.ts';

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

  return { folder, copyFolder: `${dataPath}.before-upgrade`, writeCopy };
}

test('it keeps one copy beside the store, taken before the latest upgrade, that restores', async () => {
  const ctx = await setupTest();

  await ctx.writeCopy(2000);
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
