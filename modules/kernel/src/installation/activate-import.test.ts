import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { Store } from '../core-tier/types.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { buildTestPlan, startInstalledHost } from '../test-utils/start-installed-host.ts';
import type { ActorRole, ImportedActor } from '../types.ts';
import { activateImport, activateImportAt } from './activate-import.ts';
import { createInstallation } from './create-installation.ts';
import type { ImportSummary } from './read-installation.ts';
import { readInstallation } from './read-installation.ts';
import { stageImport } from './stage-import.ts';
import { buildTestOrchard } from './test-utils/build-test-orchard.ts';

async function setupTest() {
  const calls = { attempts: 0, probes: 0 };
  const orchard = buildTestOrchard({ calls, failsReset: false });

  const store = await createTestStore(listOwnerSchemas([orchard]));

  const clock = manualClock(0);
  const ids = createTestIDs();
  const closes: string[] = [];

  const roles = [
    { role: 'owner', label: 'Owner' },
    { role: 'assistant', label: 'Assistant' },
  ];

  const kept: Store = {
    ...store,
    close: () => {
      closes.push('closed');

      return Promise.resolve();
    },
  };

  const opening = {
    keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
    clock,
    ids,
    roles: { owner: 'Owner', assistant: 'Assistant' },
  };

  const start = async () => {
    const started = await startInstalledHost(kept, { ...opening, features: [orchard] });

    if (started.kind === 'started') {
      onTestFinished(() => started.host.stop({ graceMs: 0 }));
    }

    return started;
  };

  const startOrThrow = async () => {
    const started = await start();

    if (started.kind !== 'started') {
      throw new Error(`the host did not start: ${JSON.stringify(started)}`);
    }

    return started.host;
  };

  const stageOrThrow = async (imported: readonly ImportedActor[]) => {
    const staged = await stageImport(kept, {
      ...opening,
      features: [orchard],
      importedActors: imported,
    });

    if (staged.kind !== 'staged') {
      throw new Error(`the import did not stage: ${JSON.stringify(staged)}`);
    }

    return staged;
  };

  return {
    clock,
    closes,
    start,
    startOrThrow,
    stageOrThrow,
    create: () =>
      createInstallation(kept, {
        ...opening,
        build: () => ({ plan: buildTestPlan({ features: [orchard] }), imports: [] }),
      }),
    activate: (summary: ImportSummary | null, actors: readonly ActorRole[] = roles) =>
      activateImport({ store, clock, actors }, summary),
    activateKilledBeforeCommit: (summary: ImportSummary) =>
      activateImportAt({ store, clock, actors: roles }, () => summary, {
        beforeCommit: () => Promise.reject(new Error('the import process was killed')),
      }),
    readInstallation: () => readInstallation(store),
  };
}

test('#activateImport marks the import active and keeps its summary as given', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);

  ctx.clock.advance(60_000);

  const activated = await ctx.activate({
    sourceFingerprint: 'source-41',
    manifest: { tables: [{ name: 'notes', class: 'imported', rows: 3 }], actors: ['owner'] },
  });

  const installation = await ctx.readInstallation();

  expect({ activated, installation }).toStrictEqual({
    activated: { kind: 'activated', installationID: staged.installationID },
    installation: {
      installationID: staged.installationID,
      state: 'active',
      createdAtMs: 0,
      activatedAtMs: 60_000,
      summary: {
        sourceFingerprint: 'source-41',
        manifest: { tables: [{ name: 'notes', class: 'imported', rows: 3 }], actors: ['owner'] },
      },
    },
  });
});

test('#activateImport lets the first start keep the imported actors and mint none', async () => {
  const ctx = await setupTest();

  await ctx.stageOrThrow([
    { role: 'owner', id: 'actor-owner-5c1e', label: 'Owner' },
    { role: 'assistant', id: 'actor-assistant-9d02', label: 'Assistant' },
  ]);

  await ctx.activate({ sourceFingerprint: 'source-41', manifest: {} });

  const host = await ctx.startOrThrow();

  expect(Object.fromEntries(host.actors)).toStrictEqual({
    owner: { id: 'actor-owner-5c1e', label: 'Owner' },
    assistant: { id: 'actor-assistant-9d02', label: 'Assistant' },
  });
});

test('#activateImport refuses while a declared role has no actor, and leaves the import staged', async () => {
  const ctx = await setupTest();

  await ctx.stageOrThrow([]);

  const activated = await ctx.activate({ sourceFingerprint: 'source-41', manifest: {} }, [
    { role: 'owner', label: 'Owner' },
    { role: 'sign-in', label: 'Sign-in' },
  ]);

  const installation = await ctx.readInstallation();

  expect({ activated, state: installation?.state }).toStrictEqual({
    activated: {
      kind: 'refused',
      reason: 'actors',
      detail: 'stage an actor for the role sign-in before activating',
    },
    state: 'staged',
  });
});

test('#activateImport refuses a store that was installed, not staged', async () => {
  const ctx = await setupTest();

  await ctx.create();

  const activated = await ctx.activate({ sourceFingerprint: 'source-41', manifest: {} });

  expect(activated).toStrictEqual({
    kind: 'refused',
    reason: 'not-staged',
    detail: 'the import is activated; start the installation instead',
  });
});

test('#activateImport refuses a store no import staged', async () => {
  const ctx = await setupTest();
  const activated = await ctx.activate({ sourceFingerprint: 'source-41', manifest: {} });

  expect(activated).toStrictEqual({
    kind: 'refused',
    reason: 'not-staged',
    detail: 'no import staged this store',
  });
});

test('#activateImport killed before its commit leaves the import staged, so a plain start still refuses', async () => {
  const ctx = await setupTest();

  await ctx.stageOrThrow([]);

  await ctx
    .activateKilledBeforeCommit({ sourceFingerprint: 'source-41', manifest: {} })
    .catch(() => null);

  const installation = await ctx.readInstallation();
  const started = await ctx.start();

  expect({ state: installation?.state, summary: installation?.summary, started }).toStrictEqual({
    state: 'staged',
    summary: null,
    started: {
      kind: 'refused',
      reason: 'staged',
      detail:
        'an install or import staged this store and never finished; move the file aside, then run the install or import again',
    },
  });
});

test('#activateImport activates a staged install with no summary, and records none', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);

  ctx.clock.advance(60_000);

  const activated = await ctx.activate(null);
  const installation = await ctx.readInstallation();

  expect({ activated, installation }).toStrictEqual({
    activated: { kind: 'activated', installationID: staged.installationID },
    installation: {
      installationID: staged.installationID,
      state: 'active',
      createdAtMs: 0,
      activatedAtMs: 60_000,
      summary: null,
    },
  });
});
