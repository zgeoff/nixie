import { expect, onTestFinished, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTestIDs, manualClock } from '@heynixie/kernel/test-utils';
import { openInstalledStore, restoreBackup, writeBackup } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { installSmall } from './install-small.ts';
import { startSmall } from './start-small.ts';

async function setupTest() {
  const folder = createTempDir('small-start').path;
  const files = { dataPath: join(folder, 'small.db'), rootKeyPath: join(folder, 'root.key') };

  writeFileSync(files.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const io = {
    clock: manualClock(Date.UTC(2031, 2, 3, 9)),
    ids: createTestIDs(),
    log: throwHookFailure,
  };

  const parts = {
    files,
    homeZone: 'UTC',
    origin: null,
    model: null,
    network: null,
    backupDir: null,
    ...io,
  };

  const installed = await installSmall(parts);

  invariant(installed.kind === 'installed', `the install ended ${JSON.stringify(installed)}`);

  const start = async () => {
    const small = await startSmall(parts);

    invariant(small.kind === 'started', () => `the start ended ${JSON.stringify(small)}`);

    onTestFinished(async () => {
      await small.host.stop({ graceMs: 0 });
    });

    return {
      stop: () => small.host.stop({ graceMs: 0 }),
      checkToken: (token: string) => small.signedIn.sessions.check(token, { for: 'call' }),
      signIn: async () => {
        const host = small.host.capability(small.actors.host, small.capabilities.for('host'));

        const signingIn = small.host.capability(
          small.actors['sign-in'],
          small.capabilities.for('sign-in'),
        );

        const issued = await host.act('devices.issue-operator-code', {});

        invariant(issued.kind === 'done', `the code ended ${issued.kind}`);

        const enrolled = await signingIn.act('devices.enrol', {
          clientActionID: 'first-sign-in',
          code: issued.value.code,
          deviceName: 'the kitchen tablet',
        });

        invariant(
          enrolled.kind === 'done' && enrolled.value.kind === 'enrolled',
          `the sign-in ended ${enrolled.kind}`,
        );

        return enrolled.value.token;
      },
    };
  };

  return {
    start,

    // Backs up the store of the stopped distribution, and restores that backup over it.
    restoreStore: async () => {
      const opened = await openInstalledStore(files, io);

      invariant(opened.kind === 'opened', 'the installed store did not open');

      await writeBackup(opened.store, {
        ...io,
        folder: join(folder, 'saved'),
        dataPath: files.dataPath,
        filesDir: null,
        backupDir: null,
        rootKeyPath: files.rootKeyPath,
      });

      await opened.store.close();

      await restoreBackup({
        ...io,
        from: join(folder, 'saved'),
        dataPath: files.dataPath,
        filesDir: null,
        backupDir: null,
        rootKeyPath: files.rootKeyPath,
        isConfirmed: true,
        warn: () => {},
      });
    },
  };
}

test('it ends every session of a restored store before it hands the host over', async () => {
  const ctx = await setupTest();
  const first = await ctx.start();
  const token = await first.signIn();

  await first.stop();
  await ctx.restoreStore();

  const restored = await ctx.start();
  const checked = await restored.checkToken(token);

  expect(checked.kind).toBe('refused');
});
