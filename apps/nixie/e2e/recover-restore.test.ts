import { expect, onTestFinished, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openSqliteStore, restoreBackup, writeBackup } from '@heynixie/store-sqlite';
import { openExclusiveHolder } from '@heynixie/store-sqlite/test-utils';
import { systemClock, toSettledResult } from '@zgeoff/std';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { systemIDs } from '../src/start/system-ids.ts';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';

async function setupTest() {
  const folder = createTempDir('recover-restore').path;
  const paths = { dataPath: join(folder, 'nixie.db'), filesDir: null };
  const io = { clock: systemClock, ids: systemIDs };

  const backupStore = async () => {
    const opened = await openSqliteStore(paths.dataPath, { log: () => {} });

    invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

    await writeBackup(opened.store, {
      ...paths,
      ...io,
      folder: join(folder, 'saved'),
      backupDir: null,
      rootKeyPath: null,
    });

    await opened.store.close();
  };

  const restore = () =>
    restoreBackup({
      ...paths,
      ...io,
      from: join(folder, 'saved'),
      backupDir: null,
      rootKeyPath: null,
      isConfirmed: true,
      warn: () => {},
      log: () => {},
    });

  return {
    dataPath: paths.dataPath,
    nixie: await createFaultNixie(folder),
    backupStore,
    restore,

    // Backs up the store of a nixie that has stopped, and restores that backup over it.
    restoreStore: async () => {
      await backupStore();

      const restored = await restore();

      invariant(restored.kind === 'restored', 'the backup was restored');
    },

    // Holds the whole store the way another program can, so nobody else can read it.
    lockStore: () => {
      onTestFinished(openExclusiveHolder(paths.dataPath).close);
    },
  };
}

test.each([
  {
    moment: 'with the hold of the restore kept and nobody signed out',
    point: 'after-commit:kernel.restored',
  },
  { moment: 'inside the sign-out', point: 'before-commit:devices.revoked' },
  { moment: 'right after the sign-out', point: 'after-commit:devices.revoked' },
])(
  'it answers no device of the backup after a first start that was killed $moment',
  async (row) => {
    const ctx = await setupTest();

    await using first = await ctx.nixie.start(null);

    const token = await ctx.nixie.enrol(first);

    await first.stop();
    await ctx.restoreStore();
    await ctx.nixie.startUntilKilled(row.point);

    await using second = await ctx.nixie.start(null);

    const listed = await toSettledResult(ctx.nixie.connect(second, token).list({}));

    expect(listed).toMatchObject({ status: 'rejected', reason: { code: 'UNAUTHORIZED' } });
  },
);

// The restore waits 5 s for the lock, which is a unit test's whole limit.
test('it refuses while another program locks the whole store, and keeps the store', async () => {
  const ctx = await setupTest();

  await ctx.backupStore();

  const before = readFileSync(ctx.dataPath);

  ctx.lockStore();

  const ended = await ctx.restore();

  expect({ ended, isKept: readFileSync(ctx.dataPath).equals(before) }).toStrictEqual({
    ended: {
      kind: 'refused',
      reason: 'store-locked',
      detail: `${ctx.dataPath} is locked by another program, such as a database tool; try again once it has ended`,
    },
    isKept: true,
  });
});
