import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { openSqliteStore, restoreBackup, writeBackup } from '@heynixie/store-sqlite';
import { systemClock, toSettledResult } from '@zgeoff/std';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { listNixieFeatures } from '../src/schema/list-nixie-features.ts';
import { NIXIE_ROLES } from '../src/start/constants.ts';
import { systemIDs } from '../src/start/system-ids.ts';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';

async function setupTest() {
  const folder = createTempDir('recover-restore').path;

  const paths = {
    dataPath: join(folder, 'nixie.db'),
    filesDir: null,
    listKeptFiles: () => Promise.resolve([]),
  };

  const io = { clock: systemClock, ids: systemIDs };

  return {
    nixie: await createFaultNixie(folder),

    // Backs up the store of a nixie that has stopped, and restores that backup over it.
    restoreStore: async () => {
      const opened = await openSqliteStore(paths.dataPath, { log: () => {} });

      invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

      await writeBackup(opened.store, {
        ...paths,
        ...io,
        folder: join(folder, 'saved'),
      });

      await opened.store.close();

      const restored = await restoreBackup({
        features: listNixieFeatures(),
        roles: NIXIE_ROLES,
        ...paths,
        ...io,
        from: join(folder, 'saved'),
        rootKeyPath: null,
        isConfirmed: true,
        warn: () => {},
        log: () => {},
      });

      invariant(restored.kind === 'restored', 'the backup was restored');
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
