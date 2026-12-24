import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInstallation } from '@heynixie/kernel';
import type { ImportSummary } from '@heynixie/kernel/test-utils';
import { openRootKeyRing, openSqliteStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildNixie } from '../start/build-nixie.ts';
import { NIXIE_ROLES } from '../start/constants.ts';
import { systemIDs } from '../start/system-ids.ts';
import { readJourneyStoreOrigin } from './read-journey-store-origin.ts';
import { writeInstalledStore } from './write-installed-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-journey-origin-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const dataPath = join(folder, 'nixie.db');
  const rootKeyPath = join(folder, 'root.key');

  // Creates the installation on an empty store file with the summary an import keeps, or stops
  // its one import with a throw when no summary is given, which leaves it staged.
  const stage = async (summary: ImportSummary | null) => {
    await writeFile(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));
    await writeFile(dataPath, '');

    const key = openRootKeyRing(rootKeyPath);

    invariant(key.kind === 'opened', 'the root key did not open');

    const opened = await openSqliteStore(dataPath, {
      log: throwHookFailure,
    });

    invariant(opened.kind === 'opened', 'the store did not open');

    const created = await createInstallation(opened.store, {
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

        const imports =
          summary === null
            ? [() => Promise.reject(new Error('the import stopped before it activated'))]
            : [];

        return { plan: nixie.plan, imports };
      },
      summary: () => summary,
    }).catch(() => ({ kind: 'stopped' }) as const);

    invariant(
      created.kind === (summary === null ? 'stopped' : 'created'),
      `the install ended ${created.kind}`,
    );
  };

  return {
    dataPath,
    stage,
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

  await ctx.stage({ sourceFingerprint: 'a1b2c3', manifest: { tables: 3 } });

  const origin = await ctx.readOrigin(ctx.dataPath);

  expect(origin).toStrictEqual({
    kind: 'imported',
    summary: { sourceFingerprint: 'a1b2c3', manifest: { tables: 3 } },
  });
});

test('it reads an import that never activated as staged, never as fresh', async () => {
  const ctx = await setupTest();

  await ctx.stage(null);

  const origin = await ctx.readOrigin(ctx.dataPath);

  expect(origin).toStrictEqual({ kind: 'staged' });
});
