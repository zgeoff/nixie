import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { allowAll } from '../authoring/allow-all.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { startHostPlan } from '../host/start-host.ts';
import type { StartOptions } from '../host/start-host.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import type { ActorRole, AnyFeature, HostPlan, ImportedActor } from '../types.ts';
import { activateImport, activateImportAt } from './activate-import.ts';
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

  const buildPlan = (actors: readonly ActorRole[]): HostPlan<readonly AnyFeature[]> => ({
    store: {
      ...store,
      close: () => {
        closes.push('closed');

        return Promise.resolve();
      },
    },
    keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
    clock,
    ids,
    features: [orchard],
    policy: allowAll,
    policyTimeoutMs: 5000,
    actors,
    outbox: { get: () => () => Promise.resolve({ kind: 'delivered' }) },
    coreSubjects: [],
    bind: () => {},
  });

  const start = async (options: StartOptions, actors: readonly ActorRole[] = roles) => {
    const started = await startHostPlan(buildPlan(actors), options);

    if (started.kind === 'started') {
      onTestFinished(() => started.host.stop());
    }

    return started;
  };

  const startOrThrow = async (options: StartOptions) => {
    const started = await start(options);

    if (started.kind !== 'started') {
      throw new Error(`the host did not start: ${JSON.stringify(started)}`);
    }

    return started.host;
  };

  const stageOrThrow = async (imported: readonly ImportedActor[]) => {
    const staged = await stageImport(buildPlan(roles), imported);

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
    activate: (summary: ImportSummary | null, actors: readonly ActorRole[] = roles) =>
      activateImport(buildPlan(actors), summary),
    activateKilledBeforeCommit: (summary: ImportSummary) =>
      activateImportAt(buildPlan(roles), summary, {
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

  const host = await ctx.startOrThrow({});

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
  const installed = await ctx.startOrThrow({ mode: 'install' });

  await installed.stop();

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
  const started = await ctx.start({});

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
