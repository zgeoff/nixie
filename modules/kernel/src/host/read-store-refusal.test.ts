import { expect, test } from 'bun:test';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { seedLostKeyCheck, seedRecordedVersion } from '@heynixie/events/test-utils';
import { createTestStore } from '@heynixie/storage/test-utils';
import invariant from 'tiny-invariant';
import type { KeyRing, Migration } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildHeldInstallation } from '../installation/build-held-installation.ts';
import { createInstallation } from '../installation/create-installation.ts';
import { resolveKernelInstallation } from '../installation/resolve-kernel-installation.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { buildTestPlot } from '../test-utils/build-test-plot.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { openTestKeyRing } from '../test-utils/open-test-key-ring.ts';
import { buildTestPlan } from '../test-utils/start-installed-host.ts';
import type { Feature } from '../types.ts';
import { listOwnerSchemas } from './list-owner-schemas.ts';
import { readStoreRefusal } from './read-store-refusal.ts';

async function setupTest() {
  const store = await createTestStore([]);

  const keyRing = openTestKeyRing();

  const opening = {
    keyRing,
    clock: manualClock(0),
    ids: createTestIDs(),
    roles: { keeper: 'Keeper' },
  };

  return {
    store,
    keyRing,
    readRefusal: (
      features: readonly Feature[],
      options: { readonly keyRing?: KeyRing | undefined } = {},
    ) => readStoreRefusal(store, { features, roles: opening.roles, ...options }),
    install: async (features: readonly Feature[]) => {
      const created = await createInstallation(
        { ...store, close: () => Promise.resolve() },
        { ...opening, build: () => ({ plan: buildTestPlan({ features }) }) },
      );

      invariant(created.kind === 'created', () => JSON.stringify(created));
    },
    stage: async () => {
      const staged = await resolveKernelInstallation(
        buildHeldInstallation(store, opening, null),
        'stage',
      );

      invariant(staged.kind === 'resolved', () => JSON.stringify(staged));
    },
    buildPond: (migrations: readonly Migration[]) =>
      defineFeature()({ name: 'pond', subjects: {}, migrations }).feature({ operations: {} }),
  };
}

test('it refuses an empty migration ledger', async () => {
  const ctx = await setupTest();
  const refusal = await ctx.readRefusal([]);

  expect(refusal).toStrictEqual({
    kind: 'refused',
    reason: 'store-unreadable',
    detail: expect.stringMatching(/release.*convert a copy offline/u),
  });
});

test.each([EVENTS_OWNER, KERNEL_OWNER])(
  'it refuses a ledger with only the $name owner',
  async (owner) => {
    const ctx = await setupTest();

    await ctx.store.runMigrations([owner], 0);

    const refusal = await ctx.readRefusal([]);

    expect(refusal).toStrictEqual({
      kind: 'refused',
      reason: 'store-unreadable',
      detail: expect.stringMatching(/release.*convert a copy offline/u),
    });
  },
);

test('it refuses a store whose schema is present but whose installation is absent', async () => {
  const ctx = await setupTest();

  await ctx.store.runMigrations(listOwnerSchemas([]), 0);

  const refusal = await ctx.readRefusal([]);

  expect(refusal).toStrictEqual({
    kind: 'refused',
    reason: 'not-installed',
    detail: 'the store holds no installation; install it first',
  });
});

test('it refuses an installation that was staged but never activated', async () => {
  const ctx = await setupTest();

  await ctx.stage();

  const before = ctx.store.readBytes();

  const refusal = await ctx.readRefusal([], { keyRing: ctx.keyRing });

  expect({ refusal, after: ctx.store.readBytes() }).toStrictEqual({
    refusal: {
      kind: 'refused',
      reason: 'staged',
      detail: expect.stringContaining('installation stopped before activation'),
    },
    after: before,
  });
});

test.each([false, true])(
  'it accepts a new optional owner without any writes (key provided = %s)',
  async (keyProvided) => {
    const ctx = await setupTest();

    const keyRing = keyProvided ? ctx.keyRing : undefined;

    await ctx.install([]);

    const before = ctx.store.readBytes();

    const refusal = await ctx.readRefusal([buildTestPlot()], { keyRing });

    expect({ refusal, after: ctx.store.readBytes() }).toStrictEqual({
      refusal: null,
      after: before,
    });
  },
);

test('it refuses another root key before a pending migration can run', async () => {
  const ctx = await setupTest();

  await ctx.install([]);

  const before = ctx.store.readBytes();

  const refusal = await ctx.readRefusal([buildTestPlot()], {
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(86)),
  });

  expect({ refusal, after: ctx.store.readBytes() }).toStrictEqual({
    refusal: {
      kind: 'refused',
      reason: 'key',
      detail: 'the root key is not the one this log was made with',
    },
    after: before,
  });
});

test('it refuses a store without a key binding even when no root key is supplied', async () => {
  const ctx = await setupTest();

  await ctx.install([]);

  await seedLostKeyCheck(ctx.store);

  const refusal = await ctx.readRefusal([]);

  expect(refusal).toStrictEqual({
    kind: 'refused',
    reason: 'key',
    detail: expect.stringContaining("the store's record of its key ring is gone"),
  });
});

test('it identifies duplicate migrations declared by a feature', async () => {
  const ctx = await setupTest();

  const migration: Migration = {
    name: 'plant-reeds',
    up: (db) => db.schema.createTable('pond_reeds').addColumn('name', 'text').execute(),
  };

  await ctx.install([]);

  const refusal = await ctx.readRefusal([ctx.buildPond([migration, migration])]);

  expect(refusal).toStrictEqual({
    kind: 'refused',
    reason: 'migrate',
    detail: 'pond duplicate-revision: the migration name plant-reeds appears twice',
  });
});

test('it accepts an installed feature with a pending migration without running it', async () => {
  const ctx = await setupTest();

  const first: Migration = {
    name: 'plant-reeds',
    up: (db) => db.schema.createTable('pond_reeds').addColumn('name', 'text').execute(),
  };

  const next: Migration = {
    name: 'add-height',
    up: (db) => db.schema.alterTable('pond_reeds').addColumn('height', 'integer').execute(),
  };

  await ctx.install([ctx.buildPond([first])]);

  const before = ctx.store.readBytes();

  const refusal = await ctx.readRefusal([ctx.buildPond([first, next])]);

  expect({ refusal, after: ctx.store.readBytes() }).toStrictEqual({ refusal: null, after: before });
});

test('it refuses a replaced first migration even when the old owner recorded more steps', async () => {
  const ctx = await setupTest();

  await ctx.install([
    ctx.buildPond([
      {
        name: 'create-pond',
        up: (db) => db.schema.createTable('pond_habitat').addColumn('fish', 'text').execute(),
      },
      {
        name: 'add-nest',
        up: (db) => db.schema.createTable('pond_nest').addColumn('bird', 'text').execute(),
      },
    ]),
  ]);

  const refusal = await ctx.readRefusal([
    ctx.buildPond([
      {
        name: 'create-pond',
        up: (db) => db.schema.createTable('pond_habitat').addColumn('frog', 'text').execute(),
      },
    ]),
  ]);

  expect(refusal).toStrictEqual({
    kind: 'refused',
    reason: 'store-unreadable',
    detail: expect.stringMatching(/release.*convert a copy offline/u),
  });
});

test('it reports a newer version of a declared projection', async () => {
  const ctx = await setupTest();

  const plot = buildTestPlot();

  await ctx.install([plot]);

  await seedRecordedVersion(ctx.store, plot.name, 37);

  const refusal = await ctx.readRefusal([plot]);

  expect(refusal).toStrictEqual({
    kind: 'refused',
    reason: 'newer-store',
    detail:
      'a newer release wrote this store: it holds version 37 of plot.entries, and this release has version 1',
  });
});

test('it reports newer event migrations of a declared feature', async () => {
  const ctx = await setupTest();

  await ctx.install([
    buildTestPlot([{ name: 'rename-ridge', kinds: ['plot.planted'], up: (event) => event }]),
  ]);

  const refusal = await ctx.readRefusal([buildTestPlot()]);

  expect(refusal).toStrictEqual({
    kind: 'refused',
    reason: 'newer-store',
    detail:
      'a newer release wrote this store: it holds 1 event migrations of plot, and this release has 0',
  });
});

test('it refuses a replaced event migration without repeating its recorded name', async () => {
  const ctx = await setupTest();

  await ctx.install([
    buildTestPlot([{ name: 'show-hillside', kinds: ['plot.planted'], up: (event) => event }]),
  ]);

  const refusal = await ctx.readRefusal([
    buildTestPlot([{ name: 'rename-ridge', kinds: ['plot.planted'], up: (event) => event }]),
  ]);

  expect(refusal).toStrictEqual({
    kind: 'refused',
    reason: 'store-unreadable',
    detail:
      'this release cannot read the store. Use the release that wrote it and convert a copy offline',
  });
});

test('it leaves records for omitted features alone', async () => {
  const ctx = await setupTest();

  const plot = buildTestPlot([
    { name: 'show-hillside', kinds: ['plot.planted'], up: (event) => event },
  ]);

  await ctx.install([plot]);

  await seedRecordedVersion(ctx.store, plot.name, 56);

  const before = ctx.store.readBytes();

  const refusal = await ctx.readRefusal([]);

  expect({ refusal, after: ctx.store.readBytes() }).toStrictEqual({ refusal: null, after: before });
});
