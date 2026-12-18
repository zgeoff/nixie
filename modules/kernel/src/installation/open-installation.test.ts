import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { allowAll } from '../authoring/allow-all.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startHost } from '../host/start-host.ts';
import { KERNEL_OPERATION_NAMES } from '../kernel-ops/build-kernel-operations.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { openInstallation } from './open-installation.ts';
import type { OpenedInstallation } from './open-installation.ts';
import { buildTestOrchard } from './test-utils/build-test-orchard.ts';

async function setupTest() {
  const opened = await createTestStore([]);

  // A refused start closes the store, and a test goes on with it.
  const store = { ...opened, close: () => Promise.resolve() };
  const clock = manualClock(0);
  const ids = createTestIDs();
  const roles = { you: 'you', assistant: 'the assistant' };
  const platform = { clock, ids, keyRing: openLocalKeyRing(new Uint8Array(32).fill(1)) };

  return {
    store,
    roles,
    platform,

    // An orchard built after its installation, as a distribution builds its features.
    startOrchard: async (
      installation: OpenedInstallation<string>,
      rows: readonly string[] = [...KERNEL_OPERATION_NAMES, 'orchard.plant', 'orchard.post'],
    ) => {
      const started = await startHost(installation, {
        features: [buildTestOrchard({ calls: { attempts: 0, probes: 0 }, failsReset: false })],
        capabilities: { rows },
        policy: allowAll,
        outbox: () => Promise.resolve({ kind: 'delivered' }),
      });

      if (started.kind === 'started') {
        onTestFinished(() => started.host.stop());
      }

      return started;
    },
  };
}

test('it installs, then reads the same actors on each start, as the host does', async () => {
  const ctx = await setupTest();

  const installed = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    mode: 'install',
  });

  if (installed.kind !== 'opened') {
    throw new Error(installed.detail);
  }

  const started = await ctx.startOrchard(installed);
  const opened = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  expect(installed).toMatchObject({
    kind: 'opened',
    id: expect.any(String),
    actors: {
      you: { id: expect.any(String), label: 'you' },
      assistant: { id: expect.any(String), label: 'the assistant' },
    },
  });

  expect(opened).toMatchObject({ id: installed.id, actors: installed.actors });

  expect(started.kind === 'started' && Object.fromEntries(started.host.actors)).toStrictEqual(
    installed.actors,
  );
});

test('it keeps the IDs of imported actors, and gives a role that is new an ID', async () => {
  const ctx = await setupTest();

  const first = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: { you: 'you' },
    mode: 'install',
    importedActors: [{ role: 'you', id: 'actor-fern-71', label: 'you' }],
  });

  const next = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  expect(first).toMatchObject({ actors: { you: { id: 'actor-fern-71' } } });

  expect(next).toMatchObject({
    actors: { you: { id: 'actor-fern-71' }, assistant: { id: expect.any(String) } },
  });
});

test('it refuses a store with no installation, and one that another key made', async () => {
  const ctx = await setupTest();
  const empty = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles, mode: 'install' });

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

test('it copies the store once before an upgrade, whether the kernel or a feature changes it', async () => {
  const ctx = await setupTest();

  const copies: string[] = [];

  const open = (pending: number) =>
    openInstallation(
      { ...ctx.store, readPendingMigrations: () => Promise.resolve(pending) },
      {
        ...ctx.platform,
        roles: ctx.roles,
        beforeUpgrade: () => {
          copies.push('copied');

          return Promise.resolve();
        },
      },
    );

  await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles, mode: 'install' });

  const changed = await open(1);

  const whileKernelChanged = copies.length;

  if (changed.kind !== 'opened') {
    throw new Error(changed.detail);
  }

  // The orchard's tables are new to this store, so the start upgrades it too.
  await ctx.startOrchard(changed);

  expect({ whileKernelChanged, afterStart: copies.length }).toStrictEqual({
    whileKernelChanged: 1,
    afterStart: 1,
  });
});

test('it leaves the copy to the start when only a feature changes the store', async () => {
  const ctx = await setupTest();

  const copies: string[] = [];

  await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles, mode: 'install' });

  const opened = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    beforeUpgrade: () => {
      copies.push('copied');

      return Promise.resolve();
    },
  });

  if (opened.kind !== 'opened') {
    throw new Error(opened.detail);
  }

  const beforeStart = copies.length;

  await ctx.startOrchard(opened);

  expect({ beforeStart, afterStart: copies.length }).toStrictEqual({
    beforeStart: 0,
    afterStart: 1,
  });
});

test('it refuses to start, and changes nothing, when the table lacks an installed operation', async () => {
  const ctx = await setupTest();

  const copies: string[] = [];

  await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles, mode: 'install' });

  const opened = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    beforeUpgrade: () => {
      copies.push('copied');

      return Promise.resolve();
    },
  });

  if (opened.kind !== 'opened') {
    throw new Error(opened.detail);
  }

  const rows = [...KERNEL_OPERATION_NAMES, 'orchard.plant', 'orchard.prune'];

  const refused = await ctx.startOrchard(opened, rows);

  const whileRefused = copies.length;

  const fixed = await ctx.startOrchard(opened);

  expect({ refused, whileRefused, fixed: fixed.kind, copies: copies.length }).toStrictEqual({
    refused: {
      kind: 'refused',
      reason: 'capabilities',
      detail:
        'the capabilities table has no row for orchard.post; it has a row for orchard.prune, which nothing installs',
    },
    whileRefused: 0,
    fixed: 'started',
    copies: 1,
  });
});

test.each([
  {
    title: 'the table was made without it',
    facts: { callers: ['you'], bringers: [] },
    detail: 'market brings features, and the capabilities table was made without it',
  },
  {
    title: 'it names a caller that the table does not know',
    facts: { callers: ['tasks'], bringers: ['market'] },
    detail: 'market lets you use what it brings, and the capabilities table knows no you',
  },
])('it refuses to start with a feature that brings others when $title', async (row) => {
  const ctx = await setupTest();

  const installed = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    mode: 'install',
  });

  if (installed.kind !== 'opened') {
    throw new Error(installed.detail);
  }

  const kit = defineFeature<object>()({ name: 'market', subjects: {}, migrations: [] });

  const started = await startHost(installed, {
    features: [kit.feature({ operations: {}, features: () => [], usableBy: ['you'] })],
    capabilities: { rows: KERNEL_OPERATION_NAMES, ...row.facts },
    policy: allowAll,
    outbox: () => Promise.resolve({ kind: 'delivered' }),
  });

  expect(started).toStrictEqual({
    kind: 'refused',
    reason: 'capabilities',
    detail: row.detail,
  });
});
