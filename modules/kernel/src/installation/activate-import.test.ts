import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { startInstalledHost } from '../test-utils/start-installed-host.ts';
import type { ImportedActor } from '../types.ts';
import { activateImport, activateImportAt } from './activate-import.ts';
import { openInstallation } from './open-installation.ts';
import type { OpenedInstallation } from './open-installation.ts';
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
  const roles = { owner: 'Owner', assistant: 'Assistant' };

  const hostStore = {
    ...store,
    close: () => {
      closes.push('closed');

      return Promise.resolve();
    },
  };

  const platform = {
    keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
    clock,
    ids,
    roles,
  };

  const start = async (mode: 'start' | 'install' = 'start') => {
    const started = await startInstalledHost(hostStore, {
      ...platform,
      mode,
      features: [orchard],
    });

    if (started.kind === 'started') {
      onTestFinished(() => started.host.stop());
    }

    return started;
  };

  const startOrThrow = async (mode?: 'start' | 'install') => {
    const started = await start(mode);

    if (started.kind !== 'started') {
      throw new Error(`the host did not start: ${JSON.stringify(started)}`);
    }

    return started.host;
  };

  const open = (importedActors: readonly ImportedActor[]) =>
    openInstallation(hostStore, { ...platform, mode: 'stage', importedActors });

  const stageOrThrow = async (importedActors: readonly ImportedActor[]) => {
    const installation = await open(importedActors);

    if (installation.kind === 'refused') {
      throw new Error(`the installation did not open: ${installation.detail}`);
    }

    const staged = await stageImport(installation, { features: [orchard] });

    if (staged.kind !== 'staged') {
      throw new Error(`the import did not stage: ${JSON.stringify(staged)}`);
    }

    return { ...staged, installation };
  };

  return {
    clock,
    closes,
    start,
    startOrThrow,
    stageOrThrow,
    openActive: () => openInstallation(hostStore, platform),
    activate: (installation: OpenedInstallation<string>, summary: ImportSummary | null) =>
      activateImport(installation, summary),
    activateKilledBeforeCommit: (
      installation: OpenedInstallation<string>,
      summary: ImportSummary,
    ) =>
      activateImportAt(installation, summary, {
        beforeCommit: () => Promise.reject(new Error('the import process was killed')),
      }),
    readInstallation: () => readInstallation(store),
  };
}

test('#activateImport marks the import active and keeps its summary as given', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);

  ctx.clock.advance(60_000);

  const activated = await ctx.activate(staged.installation, {
    sourceFingerprint: 'source-41',
    manifest: { tables: [{ name: 'notes', class: 'imported', rows: 3 }], actors: ['owner'] },
  });

  const installation = await ctx.readInstallation();

  expect({ activated, installation }).toStrictEqual({
    activated: { kind: 'activated', installationID: staged.installation.id },
    installation: {
      installationID: staged.installation.id,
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

  const staged = await ctx.stageOrThrow([
    { role: 'owner', id: 'actor-owner-5c1e', label: 'Owner' },
    { role: 'assistant', id: 'actor-assistant-9d02', label: 'Assistant' },
  ]);

  await ctx.activate(staged.installation, { sourceFingerprint: 'source-41', manifest: {} });

  const host = await ctx.startOrThrow();

  expect(Object.fromEntries(host.actors)).toStrictEqual({
    owner: { id: 'actor-owner-5c1e', label: 'Owner' },
    assistant: { id: 'actor-assistant-9d02', label: 'Assistant' },
  });
});

test('#activateImport refuses a store that was installed, not staged', async () => {
  const ctx = await setupTest();
  const host = await ctx.startOrThrow('install');

  await host.stop();

  const installed = await ctx.openActive();

  if (installed.kind === 'refused') {
    throw new Error(installed.detail);
  }

  const activated = await ctx.activate(installed, { sourceFingerprint: 'source-41', manifest: {} });

  expect(activated).toStrictEqual({
    kind: 'refused',
    reason: 'not-staged',
    detail: 'the import is activated; start the installation instead',
  });
});

test('#activateImport killed before its commit leaves the import staged, so a plain start still refuses', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);

  await ctx
    .activateKilledBeforeCommit(staged.installation, {
      sourceFingerprint: 'source-41',
      manifest: {},
    })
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

  const activated = await ctx.activate(staged.installation, null);
  const installation = await ctx.readInstallation();

  expect({ activated, installation }).toStrictEqual({
    activated: { kind: 'activated', installationID: staged.installation.id },
    installation: {
      installationID: staged.installation.id,
      state: 'active',
      createdAtMs: 0,
      activatedAtMs: 60_000,
      summary: null,
    },
  });
});
