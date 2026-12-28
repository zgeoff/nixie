import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInstallation } from '@heynixie/kernel';
import { openRootKeyRing, openSqliteStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildNixie } from '../start/build-nixie.ts';
import { NIXIE_ROLES } from '../start/constants.ts';
import { systemIDs } from '../start/system-ids.ts';
import { copyImportedJourneyStore } from './copy-imported-journey-store.ts';
import { readJourneyStoreOrigin } from './read-journey-store-origin.ts';
import { writeInstalledStore } from './write-installed-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-journey-origin-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const dataPath = join(folder, 'nixie.db');
  const rootKeyPath = join(folder, 'root.key');

  const stage = async () => {
    await writeFile(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));
    await writeFile(dataPath, '');

    const key = openRootKeyRing(rootKeyPath);

    invariant(key.kind === 'opened', 'the root key did not open');

    const opened = await openSqliteStore(dataPath, {
      log: throwHookFailure,
    });

    invariant(opened.kind === 'opened', 'the store did not open');

    const creation = createInstallation(opened.store, {
      keyRing: key.keyRing,
      clock: systemClock,
      ids: systemIDs,
      roles: NIXIE_ROLES,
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
          imports: [() => Promise.reject(new Error('the import stopped before it activated'))],
        };
      },
    });

    await expect(creation).rejects.toThrow('the import stopped before it activated');
  };

  return {
    dataPath,
    stage,
    copyImport: () => copyImportedJourneyStore(folder, 'empty'),
    writeFresh: () => writeInstalledStore(folder),
    readOrigin: readJourneyStoreOrigin,
  };
}

test('it reads a fresh install as fresh, so an imported journey on it fails its check', async () => {
  const ctx = await setupTest();
  const store = await ctx.writeFresh();
  const origin = await ctx.readOrigin(store.dataPath);

  expect(origin).toStrictEqual({ kind: 'fresh' });
});

test('it reads an activated import as imported, with the summary the import recorded', async () => {
  const ctx = await setupTest();
  const store = await ctx.copyImport();
  const origin = await ctx.readOrigin(store.dataPath);

  expect(origin).toStrictEqual({
    kind: 'imported',
    summary: {
      sourceFingerprint: expect.stringMatching(/^nixie\.db:[a-f0-9]{64},keys\.db:[a-f0-9]{64}$/u),
      manifest: expect.objectContaining({
        actors: expect.arrayContaining([
          { role: 'owner', id: '5846ae12-9b9a-4e11-a626-16ef25970908', label: 'Owner' },
        ]),
      }),
    },
  });
});

test('it reads an import that never activated as staged, never as fresh', async () => {
  const ctx = await setupTest();

  await ctx.stage();

  const origin = await ctx.readOrigin(ctx.dataPath);

  expect(origin).toStrictEqual({ kind: 'staged' });
});
