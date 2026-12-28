import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInstallation, openInstallation } from '@heynixie/kernel';
import { openRootKeyRing, openSqliteStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildNixie } from '../start/build-nixie.ts';
import { NIXIE_ROLES } from '../start/constants.ts';
import { systemIDs } from '../start/system-ids.ts';
import { copyImportedJourneyStore } from './copy-imported-journey-store.ts';
import { readJourneyStoreOrigin } from './read-journey-store-origin.ts';
import type { InstalledStore } from './write-installed-store.ts';
import { writeInstalledStore } from './write-installed-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-journey-origin-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const dataPath = join(folder, 'nixie.db');
  const rootKeyPath = join(folder, 'root.key');
  const parts = { clock: systemClock, ids: systemIDs, roles: NIXIE_ROLES };

  const openStore = async (paths: InstalledStore) => {
    const key = openRootKeyRing(paths.rootKeyPath);

    invariant(key.kind === 'opened', 'the root key did not open');

    const opened = await openSqliteStore(paths.dataPath, { log: throwHookFailure });

    invariant(opened.kind === 'opened', 'the store did not open');

    return {
      store: opened.store,
      parts: { ...parts, keyRing: key.keyRing },
    };
  };

  const stage = async () => {
    await writeFile(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));
    await writeFile(dataPath, '');

    const opened = await openStore({ dataPath, rootKeyPath });

    const creation = createInstallation(opened.store, {
      ...opened.parts,
      build: (actors) => {
        const nixie = buildNixie(actors, {
          homeZone: 'UTC',
          clock: systemClock,
          ids: systemIDs,
          log: () => {},
        });

        onTestFinished(() => nixie.built.search.close());

        return {
          plan: nixie.plan,
          initialize: () => Promise.reject(new Error('setup stopped before activation')),
        };
      },
    });

    await expect(creation).rejects.toThrow('setup stopped before activation');
  };

  return {
    dataPath,
    stage,
    copyImport: () => copyImportedJourneyStore(folder, 'empty'),
    writeFresh: () => writeInstalledStore(folder),
    readOrigin: readJourneyStoreOrigin,
    readOwner: async (store: InstalledStore) => {
      const opened = await openStore(store);

      try {
        const installation = await openInstallation(opened.store, {
          ...opened.parts,
          rootKeyTexts: [],
          beforeUpgrade: null,
          endUpgrade: null,
        });

        invariant(installation.kind === 'opened', 'the installation did not open');

        return installation.actors.owner;
      } finally {
        await opened.store.close();
      }
    },
  };
}

test('it rejects a fresh install as an activated import', async () => {
  const ctx = await setupTest();
  const store = await ctx.writeFresh();
  const activatedImport = await ctx.readOrigin(store.dataPath);

  expect(activatedImport).toBe(false);
});

test('it identifies an activated import and keeps its owner ID', async () => {
  const ctx = await setupTest();
  const store = await ctx.copyImport();
  const activatedImport = await ctx.readOrigin(store.dataPath);
  const owner = await ctx.readOwner(store);

  expect({ activatedImport, ownerID: owner.id }).toStrictEqual({
    activatedImport: true,
    ownerID: '5846ae12-9b9a-4e11-a626-16ef25970908',
  });
});

test('it rejects an unfinished installation as an activated import', async () => {
  const ctx = await setupTest();

  await ctx.stage();

  const activatedImport = await ctx.readOrigin(ctx.dataPath);

  expect(activatedImport).toBe(false);
});
