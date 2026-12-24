import { expect, onTestFinished, test } from 'bun:test';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineFeature } from '@heynixie/kernel';
import type { LogFields } from '@heynixie/kernel';
import { createTestIDs, manualClock } from '@heynixie/kernel/test-utils';
import { readStoreRows } from '@heynixie/secrets/test-utils';
import { openInstalledStore, restoreBackup, writeBackup } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { buildSmall } from './build-small.ts';
import { ROLES } from './constants.ts';
import { installSmall } from './install-small.ts';
import { startOnStore, startSmall } from './start-small.ts';
import { listSmallSurfaces } from './surfaces/list-small-surfaces.ts';

async function setupTest(rootKey = crypto.getRandomValues(new Uint8Array(32))) {
  const folder = createTempDir('small-start').path;
  const files = { dataPath: join(folder, 'small.db'), rootKeyPath: join(folder, 'root.key') };

  writeFileSync(files.rootKeyPath, rootKey);

  const lines: string[] = [];

  const io = {
    clock: manualClock(Date.UTC(2031, 2, 3, 9)),
    ids: createTestIDs(),
    log: (event: string, fields?: LogFields) => {
      lines.push(JSON.stringify({ event, ...fields }));

      throwHookFailure(event, fields);
    },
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
      log: small.log,
      operations: small.capabilities.rows,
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

  // Starts with a feature that this store has no table for, as a later release does.
  const startUpgraded = async () => {
    const kit = defineFeature<object>()({
      name: 'shed',
      subjects: {},
      migrations: [
        {
          name: 'create-shed',
          up: (db) => db.schema.createTable('shed_tools').addColumn('id', 'text').execute(),
        },
      ],
    });

    const shed = kit.feature({ operations: {} });

    const small = await startOnStore(parts, ROLES, (actors, options) => {
      const built = buildSmall(actors, options, listSmallSurfaces);

      return { plan: { ...built.plan, features: [...built.plan.features, shed] as const } };
    });

    invariant(small.kind === 'started', () => `the start ended ${JSON.stringify(small)}`);

    onTestFinished(async () => {
      await small.host.stop({ graceMs: 0 });
    });
  };

  return {
    start,
    startUpgraded,
    lines,

    // The name of every table in the store of the stopped distribution.
    readTableNames: async () => {
      const opened = await openInstalledStore(files, io);

      invariant(opened.kind === 'opened', 'the installed store did not open');

      const tables = await readStoreRows(opened.store);

      await opened.store.close();

      return tables.map((entry) => entry.table);
    },
    readRootKey: () => readFileSync(files.rootKeyPath),

    // Each upgrade copy beside the store, with the files it holds.
    readUpgradeCopies: () =>
      readdirSync(folder)
        .filter((name) => name.startsWith('small.db.schema-'))
        .map((name) => ({ name, files: readdirSync(join(folder, name)) })),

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

test('it runs with no table and no operation of the vault that it leaves out', async () => {
  const ctx = await setupTest();
  const small = await ctx.start();

  await small.stop();

  const tables = await ctx.readTableNames();

  expect(tables).toContain('secrets_secret_current');

  expect([...tables, ...small.operations]).not.toSatisfyAny((name: string) =>
    name.startsWith('vault'),
  );
});

test('it copies the store before an upgrade, and takes the keys out of the copy once it runs', async () => {
  const ctx = await setupTest();

  await ctx.startUpgraded();

  expect(ctx.readUpgradeCopies()).toStrictEqual([
    { name: expect.stringMatching(/^small\.db\.schema-\d+$/u), files: ['nixie.db'] },
  ]);
});

test('it scrubs its root key, in each form that a text writes it', async () => {
  const ctx = await setupTest();
  const small = await ctx.start();

  const key = ctx.readRootKey();

  small.log('shed.said', {
    hex: key.toString('hex'),
    base64: key.toString('base64'),
    unpadded: key.toString('base64').replace(/=$/u, ''),
    base64url: key.toString('base64url'),
  });

  expect(ctx.lines.at(-1)).toBe(
    JSON.stringify({
      event: 'shed.said',
      hex: '[secret removed]',
      base64: '[secret removed]',
      unpadded: '[secret removed]',
      base64url: '[secret removed]',
    }),
  );
});

test('it scrubs a root key whose 32 bytes are text, as that text', async () => {
  const ctx = await setupTest(new TextEncoder().encode('thistle-Barrow-7731-fennel-Gate9'));
  const small = await ctx.start();

  small.log('shed.said', { note: 'the key is thistle-Barrow-7731-fennel-Gate9' });

  expect(ctx.lines.at(-1)).toBe(
    JSON.stringify({ event: 'shed.said', note: 'the key is [secret removed]' }),
  );
});

test('it scrubs a root key of text where JSON or a URL escapes it, and leaves its words alone', async () => {
  const key = String.raw`thistle "Barrow"\7731 fennel-Gat`;

  const ctx = await setupTest(new TextEncoder().encode(key));
  const small = await ctx.start();

  small.log('shed.said', {
    json: JSON.stringify({ key }),
    url: `https://shed.test/?key=${encodeURIComponent(key)}`,
    words: 'thistle, Barrow and fennel by the Gate',
  });

  expect(ctx.lines.at(-1)).toBe(
    JSON.stringify({
      event: 'shed.said',
      json: '{"key":"[secret removed]"}',
      url: 'https://shed.test/?key=[secret removed]',
      words: 'thistle, Barrow and fennel by the Gate',
    }),
  );
});

test('it starts with a root key of words and spaces that the mark for a secret holds', async () => {
  const ctx = await setupTest(new TextEncoder().encode('secret removed'.padEnd(32)));
  const small = await ctx.start();

  small.log('shed.said', { note: 'the secret removed the weeds' });

  expect(ctx.lines.at(-1)).toBe(
    JSON.stringify({ event: 'shed.said', note: 'the secret removed the weeds' }),
  );
});
