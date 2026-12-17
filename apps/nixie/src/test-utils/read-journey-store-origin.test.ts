import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { activateImport, stageImport } from '@heynixie/kernel';
import type { ImportSummary } from '@heynixie/kernel';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildNixieFeatures } from '../start/build-nixie-features.ts';
import { NIXIE_ACTOR_ROLES } from '../start/constants.ts';
import { openNixieKeyRing } from '../start/open-nixie-key-ring.ts';
import { systemIDs } from '../start/system-ids.ts';
import { readJourneyStoreOrigin } from './read-journey-store-origin.ts';
import { writeFreshJourneyStore } from './write-fresh-journey-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-journey-origin-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const dataPath = join(folder, 'nixie.db');
  const rootKeyPath = join(folder, 'root.key');

  // Stages an import of no events on an empty store file, as the import's first step does, and
  // activates it with the summary when one is given.
  const stage = async (summary: ImportSummary | null) => {
    await writeFile(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));
    await writeFile(dataPath, '');

    const key = openNixieKeyRing(rootKeyPath);

    invariant(key.kind === 'opened', 'the root key did not open');

    const opened = await openSqliteStore(dataPath, {
      onCommitHookError: (error: unknown) => {
        throw error;
      },
    });

    invariant(opened.kind === 'opened', 'the store did not open');

    const plan = {
      store: opened.store,
      keyRing: key.keyRing,
      clock: systemClock,
      ids: systemIDs,
      features: buildNixieFeatures().features,
      actors: NIXIE_ACTOR_ROLES,
    };

    const staged = await stageImport(plan, []);

    invariant(staged.kind === 'staged', `the import did not stage: ${JSON.stringify(staged)}`);

    const activated = summary === null ? null : await activateImport(plan, summary);

    await opened.store.close();

    invariant(activated === null || activated.kind === 'activated', 'the import did not activate');
  };

  return {
    dataPath,
    stage,
    writeFresh: () => writeFreshJourneyStore(folder, systemClock),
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
