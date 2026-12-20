import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { startHost } from '../host/start-host.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { buildTestPlan } from '../test-utils/start-installed-host.ts';
import type { ImportedActor } from '../types.ts';
import { createInstallation } from './create-installation.ts';
import { openInstallation } from './open-installation.ts';
import type { OpenedInstallation } from './open-installation.ts';
import { stageImport } from './stage-import.ts';
import { buildTestOrchard } from './test-utils/build-test-orchard.ts';

async function setupTest() {
  const opened = await createTestStore([]);

  // A refused start and createInstallation close the store, and a test goes on with it.
  const store = { ...opened, close: () => Promise.resolve() };
  const clock = manualClock(0);
  const ids = createTestIDs();
  const roles = { you: 'you', assistant: 'the assistant' };
  const platform = { clock, ids, keyRing: openLocalKeyRing(new Uint8Array(32).fill(1)) };
  const orchard = buildTestOrchard({ calls: { attempts: 0, probes: 0 }, failsReset: false });

  return {
    store,
    roles,
    platform,

    // Records the copy as it is made, and the end of the upgrade as it ends.
    buildUpgrade: (steps: string[]) => () => {
      steps.push('copied');

      const end = () => {
        steps.push('ended');

        return Promise.resolve();
      };

      return Promise.resolve(end);
    },
    create: (imported: readonly ImportedActor[] = [], wanted: Record<string, string> = roles) =>
      createInstallation(store, {
        ...platform,
        roles: wanted,
        build: () => buildTestPlan({ features: [orchard] }),
        imports: [],
        importedActors: imported,
      }),

    // An orchard built after its installation, as a distribution builds its features.
    startOrchard: async (installation: OpenedInstallation) => {
      const started = await startHost(installation, buildTestPlan({ features: [orchard] }));

      if (started.kind === 'started') {
        onTestFinished(() => started.host.stop());
      }

      return started;
    },
  };
}

test('#openInstallation reads the actors that the installation made, the same on each start', async () => {
  const ctx = await setupTest();
  const created = await ctx.create();
  const installation = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  const started = await ctx.startOrchard(installation);
  const again = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  expect({
    installation: { kind: installation.kind, id: installation.id, actors: installation.actors },
    again: again.kind === 'opened' && again.actors,
    host: started.kind === 'started' && Object.fromEntries(started.host.actors),
  }).toStrictEqual({
    installation: {
      kind: 'opened',
      id: created.kind === 'created' ? created.id : 'none',
      actors: {
        you: { id: expect.any(String), label: 'you' },
        assistant: { id: expect.any(String), label: 'the assistant' },
      },
    },
    again: installation.actors,
    host: installation.actors,
  });
});

test('#openInstallation keeps the IDs of the actors the installation imported', async () => {
  const ctx = await setupTest();

  await ctx.create([{ role: 'you', id: 'actor-fern-71', label: 'you' }]);

  const installation = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  expect(installation).toMatchObject({
    actors: { you: { id: 'actor-fern-71' }, assistant: { id: expect.any(String) } },
  });
});

test('#openInstallation refuses a role the installation has no actor for, and mints none', async () => {
  const ctx = await setupTest();

  await ctx.create([], { you: 'you' });

  const installation = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  expect(installation).toStrictEqual({
    kind: 'refused',
    reason: 'actors',
    detail:
      'the installation has no actor for the role assistant; create a new installation, or import one that holds the role',
  });
});

test('#openInstallation refuses a store with no installation, and one that another key made', async () => {
  const ctx = await setupTest();
  const empty = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  await ctx.create();

  const locked = await openInstallation(ctx.store, {
    ...ctx.platform,
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(9)),
    roles: ctx.roles,
  });

  expect([empty, locked]).toMatchObject([
    { kind: 'refused', reason: 'not-installed' },
    { kind: 'refused', reason: 'key' },
  ]);
});

test('#openInstallation refuses a store whose install or import never finished', async () => {
  const ctx = await setupTest();

  await stageImport(ctx.store, { ...ctx.platform, roles: ctx.roles, features: [] });

  const installation = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  expect(installation).toStrictEqual({
    kind: 'refused',
    reason: 'staged',
    detail:
      'an install or import staged this store and never finished; move the file aside, then run the install or import again',
  });
});

test('#openInstallation copies the store once before an upgrade, whether the kernel or a feature changes it, and ends the upgrade once the host is whole', async () => {
  const ctx = await setupTest();

  const steps: string[] = [];

  await ctx.create();

  const installation = await openInstallation(
    { ...ctx.store, readMigrations: () => Promise.resolve({ ran: 1, pending: 1 }) },
    {
      ...ctx.platform,
      roles: ctx.roles,
      beforeUpgrade: ctx.buildUpgrade(steps),
    },
  );

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  const whileOpen = [...steps];

  await ctx.startOrchard(installation);

  expect({ whileOpen, afterStart: steps }).toStrictEqual({
    whileOpen: ['copied'],
    afterStart: ['copied', 'ended'],
  });
});

test('#startHost never ends the upgrade when the start fails', async () => {
  const ctx = await setupTest();

  const steps: string[] = [];

  await ctx.create();

  const installation = await openInstallation(
    { ...ctx.store, readMigrations: () => Promise.resolve({ ran: 1, pending: 1 }) },
    {
      ...ctx.platform,
      roles: ctx.roles,
      beforeUpgrade: ctx.buildUpgrade(steps),
    },
  );

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  const gate = {
    key: 'gate',
    start: () => {
      throw new Error('the gate is locked');
    },
  };

  await Promise.allSettled([
    startHost(installation, buildTestPlan({ features: [], services: [gate] })),
  ]);

  expect(steps).toStrictEqual(['copied']);
});

test('#openInstallation leaves the copy to the start when only a feature changes the store', async () => {
  const ctx = await setupTest();

  const steps: string[] = [];

  await createInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    build: () => buildTestPlan({ features: [] }),
    imports: [],
  });

  const installation = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    beforeUpgrade: ctx.buildUpgrade(steps),
  });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  const beforeStart = [...steps];

  // The orchard's tables are new to this store, so the start upgrades it.
  await ctx.startOrchard(installation);

  expect({ beforeStart, afterStart: steps }).toStrictEqual({
    beforeStart: [],
    afterStart: ['copied', 'ended'],
  });
});

test('#openInstallation makes no copy on a start with nothing to migrate', async () => {
  const ctx = await setupTest();

  const steps: string[] = [];

  await ctx.create();

  const installation = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    beforeUpgrade: ctx.buildUpgrade(steps),
  });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  await ctx.startOrchard(installation);

  expect(steps).toStrictEqual([]);
});
