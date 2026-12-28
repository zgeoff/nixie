import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { readInstallation } from '../test-utils/read-installation.ts';
import { buildTestPlan, startInstalledHost } from '../test-utils/start-installed-host.ts';
import type { ActorRole } from '../types.ts';
import { activateInstallation } from './activate-installation.ts';
import { createInstallation, createInstallationAt } from './create-installation.ts';
import { buildTestOrchard } from './test-utils/build-test-orchard.ts';

async function setupTest() {
  const calls = { attempts: 0, probes: 0 };
  const orchard = buildTestOrchard({ calls, failsReset: false });

  const store = await createTestStore(listOwnerSchemas([orchard]));

  const clock = manualClock(0);
  const ids = createTestIDs();

  const roles = [
    { role: 'owner', label: 'Owner' },
    { role: 'assistant', label: 'Assistant' },
  ];

  const kept = { ...store, close: () => Promise.resolve() };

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

  return {
    clock,
    start,
    create: () =>
      createInstallation(kept, {
        ...opening,
        build: () => ({ plan: buildTestPlan({ features: [orchard] }) }),
      }),
    stage: () =>
      expect(
        createInstallationAt(
          kept,
          {
            ...opening,
            build: () => ({ plan: buildTestPlan({ features: [orchard] }) }),
          },
          { beforeCommit: () => Promise.reject(new Error('stopped')) },
        ),
      ).rejects.toThrow('stopped'),
    activate: (actors: readonly ActorRole[] = roles) =>
      activateInstallation({ store, clock, actors }, {}),
    readInstallation: () => readInstallation(store),
    seed: {
      damagedRecord: (actors: string) =>
        store.withWriteTransaction(async (tx) => {
          await KERNEL_OWNER.toTables(tx)
            .updateTable('kernel_installation')
            .set({ actors })
            .execute();
        }),
    },
  };
}

test('#activateInstallation refuses while a declared role has no actor, and leaves the installation staged', async () => {
  const ctx = await setupTest();

  await ctx.stage();

  const activated = await ctx.activate([
    { role: 'owner', label: 'Owner' },
    { role: 'sign-in', label: 'Sign-in' },
  ]);

  const installation = await ctx.readInstallation();

  expect({ activated, state: installation?.state }).toStrictEqual({
    activated: {
      kind: 'refused',
      reason: 'actors',
      detail: 'the installation has no actor for the role sign-in',
    },
    state: 'staged',
  });
});

test('#activateInstallation leaves conflicting historical roles staged', async () => {
  const ctx = await setupTest();

  await ctx.stage();
  await ctx.seed.damagedRecord('[{"role":"helper","id":"a"},{"role":"reader","id":"a"}]');

  const activated = await ctx.activate();
  const installation = await ctx.readInstallation();

  expect({ activated, state: installation?.state }).toStrictEqual({
    activated: {
      kind: 'refused',
      reason: 'installation',
      detail: "the installation's record of its actors is damaged; restore the store from a backup",
    },
    state: 'staged',
  });
});

test('#activateInstallation refuses a store that was installed, not staged', async () => {
  const ctx = await setupTest();

  await ctx.create();

  const activated = await ctx.activate();

  expect(activated).toStrictEqual({
    kind: 'refused',
    reason: 'not-staged',
    detail: 'the installation is active. Start it instead',
  });
});

test('#activateInstallation refuses an unstaged store', async () => {
  const ctx = await setupTest();
  const activated = await ctx.activate();

  expect(activated).toStrictEqual({
    kind: 'refused',
    reason: 'not-staged',
    detail: 'the store has no staged installation',
  });
});

test('#activateInstallation killed before its commit leaves the installation staged, so a plain start still refuses', async () => {
  const ctx = await setupTest();

  await ctx.stage();

  const installation = await ctx.readInstallation();
  const started = await ctx.start();

  expect({ state: installation?.state, summary: installation?.summary, started }).toStrictEqual({
    state: 'staged',
    summary: null,
    started: {
      kind: 'refused',
      reason: 'staged',
      detail:
        'installation stopped before activation. Keep the staged file and retry the install at a new path',
    },
  });
});

test('#activateInstallation records the activation time when the transaction commits', async () => {
  const ctx = await setupTest();

  await ctx.stage();

  ctx.clock.advance(60_000);

  const activated = await ctx.activate();
  const installation = await ctx.readInstallation();

  expect({ activated, installation }).toStrictEqual({
    activated: { kind: 'activated', installationID: expect.any(String) },
    installation: {
      installationID: activated.kind === 'activated' ? activated.installationID : 'none',
      state: 'active',
      createdAtMs: 0,
      activatedAtMs: 60_000,
      summary: null,
    },
  });
});
