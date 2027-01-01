import { expect, expectTypeOf, onTestFinished, test } from 'bun:test';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import type { Migration, OwnerSchema } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import invariant from 'tiny-invariant';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { readStoreRefusal } from '../host/read-store-refusal.ts';
import { startHost } from '../host/start-host.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { buildMarket } from '../test-utils/build-market.ts';
import { buildTestCapabilities } from '../test-utils/build-test-capabilities.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { buildTestPlan } from '../test-utils/start-installed-host.ts';
import type { Feature, TableFacts } from '../types.ts';
import { createInstallation, createInstallationAt } from './create-installation.ts';
import { openInstallation } from './open-installation.ts';
import type { OpenedInstallation, Opening } from './open-installation.ts';
import { buildTestOrchard } from './test-utils/build-test-orchard.ts';

async function setupTest() {
  const opened = await createTestStore([]);

  // A refused start and createInstallation close the store, and a test goes on with it.
  const store = { ...opened, close: () => Promise.resolve() };
  const clock = manualClock(0);
  const ids = createTestIDs();
  const roles = { you: 'you', assistant: 'the assistant' };

  const platform = {
    clock,
    ids,
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(1)),
    rootKeyTexts: [],
  };

  const orchard = buildTestOrchard({ calls: { attempts: 0, probes: 0 }, failsReset: false });

  return {
    store,
    roles,
    platform,

    create: (wanted: Record<string, string> = roles) =>
      createInstallation(store, {
        ...platform,
        roles: wanted,
        build: () => ({ plan: buildTestPlan({ features: [orchard] }) }),
      }),

    // Each projection the store has built, with the version it was built at.
    readProjections: () =>
      store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx).selectFrom('events_projections').selectAll().execute(),
      ),

    // An orchard built after its installation, as a distribution builds its features.
    startOrchard: async (installation: OpenedInstallation) => {
      const started = await startHost(installation, buildTestPlan({ features: [orchard] }));

      if (started.kind === 'started') {
        onTestFinished(() => started.host.stop({ graceMs: 0 }));
      }

      return started;
    },

    // An installation with no feature, which each later start upgrades.
    installEmpty: () =>
      createInstallation(store, {
        ...platform,
        roles,
        build: () => ({ plan: buildTestPlan({ features: [] }) }),
      }),
    installCoreBaseline: async () => {
      const baseline = listOwnerSchemas([]).map((owner) => ({
        name: owner.name,
        migrations: owner.migrations.slice(0, 1),
      }));

      const baselineStore = {
        ...store,
        readMigrations: () => store.readMigrations(baseline),
        runMigrations: (_owners, atMs) => store.runMigrations(baseline, atMs),
      } satisfies typeof store;

      const created = await createInstallation(baselineStore, {
        ...platform,
        roles,
        build: () => ({ plan: buildTestPlan({ features: [] }) }),
      });

      invariant(created.kind === 'created', () => JSON.stringify(created));

      return created;
    },
    buildStoreUpgrade: () => {
      const next: Migration = {
        name: 'add-summary-format',
        up: (db) =>
          db.schema.alterTable('kernel_installation').addColumn('summary_format', 'text').execute(),
      };

      const kernel = {
        ...KERNEL_OWNER,
        migrations: [...KERNEL_OWNER.migrations, next],
      };

      const schemas = [EVENTS_OWNER, kernel];

      const pickSchemas = (owners: readonly OwnerSchema[]) =>
        owners.map((owner) => (owner.name === kernel.name ? kernel : owner));

      const upgradedStore = {
        ...store,
        readMigrations: (owners) => store.readMigrations(pickSchemas(owners)),
        runMigrations: (owners, atMs) => store.runMigrations(pickSchemas(owners), atMs),
      } satisfies typeof store;

      return { store: upgradedStore, schemas };
    },
    startWithTable: async (
      installation: OpenedInstallation,
      features: readonly Feature[],
      capabilities: TableFacts,
    ) => {
      const started = await startHost(installation, buildTestPlan({ features, capabilities }));

      if (started.kind === 'started') {
        onTestFinished(() => started.host.stop({ graceMs: 0 }));
      }

      return started;
    },
    orchard,
  };
}

test('#startHost opens the installation without loading the saved summary', async () => {
  const ctx = await setupTest();

  await ctx.create();

  const statements = ctx.store.recordStatements();

  const installation = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  invariant(installation.kind === 'opened');

  const started = await ctx.startOrchard(installation);

  const summaryReads = statements
    .map((statement) => statement.sql)
    .filter((sql) => /^select .*?(?:summary|\*).*? from "kernel_installation"/u.test(sql));

  expect({ kind: started.kind, summaryReads }).toStrictEqual({ kind: 'started', summaryReads: [] });
});

test('#openInstallation reads the actors that the installation made, the same on each start', async () => {
  const ctx = await setupTest();
  const created = await ctx.create();
  const installation = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  const started = await ctx.startOrchard(installation);

  invariant(started.kind === 'started');

  const listed = await started.host
    .capability(installation.actors.you, ['kernel.actors'])
    .act('kernel.actors', {});

  const again = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  expect({
    installation: { kind: installation.kind, id: installation.id, actors: installation.actors },
    again: again.kind === 'opened' && again.actors,
    listed: listed.kind === 'done' && listed.value,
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
    listed: expect.toIncludeSameMembers([
      { ...installation.actors.you, role: 'you' },
      { ...installation.actors.assistant, role: 'assistant' },
    ]),
  });
});

test('#openInstallation makes an actor for a role that is new to the installation, and the next start keeps it', async () => {
  const ctx = await setupTest();

  await ctx.create({ you: 'you' });

  const first = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });
  const second = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  invariant(first.kind === 'opened' && second.kind === 'opened', 'the store did not open');

  expect(first.actors.assistant).toStrictEqual({
    id: expect.any(String),
    label: ctx.roles.assistant,
  });

  expect(second.actors).toStrictEqual(first.actors);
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

test('#readStoreRefusal admits an active core baseline with the right key before upgrading it', async () => {
  const ctx = await setupTest();
  const created = await ctx.installCoreBaseline();

  const upgrade = ctx.buildStoreUpgrade();
  const before = ctx.store.readBytes();

  const refusal = await readStoreRefusal(upgrade.store, {
    features: [],
    roles: ctx.roles,
    keyRing: ctx.platform.keyRing,
  });

  const afterRead = ctx.store.readBytes();

  const pending = await ctx.store.readMigrations(upgrade.schemas);
  const opened = await openInstallation(upgrade.store, { ...ctx.platform, roles: ctx.roles });
  const migrated = await ctx.store.readMigrations(upgrade.schemas);

  const declared = upgrade.schemas.flatMap((owner) => owner.migrations).length;

  invariant(opened.kind === 'opened', () => JSON.stringify(opened));

  expect({
    refusal,
    afterRead,
    pending,
    id: opened.id,
    actors: opened.actors,
    migrated,
  }).toStrictEqual({
    refusal: null,
    afterRead: before,
    pending: { ran: 2, pending: declared - 2, refusal: null },
    id: created.id,
    actors: created.actors,
    migrated: { ran: declared, pending: 0, refusal: null },
  });
});

test('#openInstallation leaves the core baseline readable when its root key does not match', async () => {
  const ctx = await setupTest();

  await ctx.installCoreBaseline();

  const upgrade = ctx.buildStoreUpgrade();
  const before = ctx.store.readBytes();

  const refused = await openInstallation(upgrade.store, {
    ...ctx.platform,
    roles: ctx.roles,
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(9)),
  });

  const after = ctx.store.readBytes();

  const older = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
  });

  expect({
    refused,
    after,
    older: older.kind === 'refused' ? older.reason : older.kind,
  }).toStrictEqual({
    refused: {
      kind: 'refused',
      reason: 'key',
      detail: 'the root key is not the one this log was made with',
    },
    after: before,
    older: 'opened',
  });
});

test('#openInstallation refuses a store whose installation never finished', async () => {
  const ctx = await setupTest();

  await expect(
    createInstallationAt(
      ctx.store,
      {
        ...ctx.platform,
        roles: ctx.roles,
        build: () => ({ plan: buildTestPlan({ features: [] }) }),
      },
      { afterStaging: () => Promise.reject(new Error('stopped')) },
    ),
  ).rejects.toThrow('stopped');

  const installation = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  expect(installation).toStrictEqual({
    kind: 'refused',
    reason: 'staged',
    detail:
      'installation stopped before activation. Keep the staged file and retry the install at a new path',
  });
});

test('#startHost refuses a table with no row for an installed operation, names it, and changes nothing in the store', async () => {
  const ctx = await setupTest();

  await ctx.installEmpty();

  const installation = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  const table = buildTestCapabilities([ctx.orchard]);

  const before = await ctx.readProjections();

  const refused = await ctx.startWithTable(installation, [ctx.orchard], {
    ...table,
    rows: table.rows.filter((row) => row !== 'orchard.post'),
  });

  const whileRefused = await ctx.readProjections();
  const fixed = await ctx.startWithTable(installation, [ctx.orchard], table);

  expect({ refused, whileRefused, fixed: fixed.kind }).toStrictEqual({
    refused: {
      kind: 'refused',
      reason: 'capabilities',
      detail: 'the capabilities table has no row for orchard.post',
    },
    whileRefused: before,
    fixed: 'started',
  });
});

test('#startHost refuses a table with a row for an operation that nothing installs, by name', async () => {
  const ctx = await setupTest();

  await ctx.installEmpty();

  const installation = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  const table = buildTestCapabilities([ctx.orchard]);

  const refused = await ctx.startWithTable(installation, [ctx.orchard], {
    ...table,
    rows: [...table.rows, 'orchard.prune'],
  });

  expect(refused).toStrictEqual({
    kind: 'refused',
    reason: 'capabilities',
    detail: 'it has a row for orchard.prune, which nothing installs',
  });
});

test('#startHost refuses a feature that lets a caller the table knows nothing of use what it brings, by name', async () => {
  const ctx = await setupTest();

  await ctx.installEmpty();

  const installation = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  const market = buildMarket();

  const refused = await ctx.startWithTable(installation, [market], {
    ...buildTestCapabilities([market]),
    callers: ['gardener'],
  });

  expect(refused).toStrictEqual({
    kind: 'refused',
    reason: 'capabilities',
    detail: 'market lets you use what it brings, and the capabilities table knows no you',
  });
});

test('#startHost refuses a table made without a feature that brings others', async () => {
  const ctx = await setupTest();

  await ctx.installEmpty();

  const installation = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  const market = buildMarket();

  const refused = await ctx.startWithTable(installation, [market], {
    ...buildTestCapabilities([market]),
    bringers: [],
  });

  expect(refused).toStrictEqual({
    kind: 'refused',
    reason: 'capabilities',
    detail: 'market brings features, and the capabilities table was made without it',
  });
});

test('#openInstallation takes no opening that leaves out the root key', () => {
  expectTypeOf<Omit<Opening, 'rootKeyTexts'>>().not.toExtend<Opening>();
});

test.each([
  ['a text', { scrubPayload: () => ({}) }],
  [
    'a text in its second form',
    { scrubText: (text: string) => text.replaceAll('0fb1-thistle', ''), scrubPayload: () => ({}) },
  ],
  ['an event', { scrubText: () => '' }],
])(
  '#startHost refuses a plan that leaves the root key in %s, and never prints it',
  async (_where, scrubs) => {
    const ctx = await setupTest();

    await ctx.create();

    const installation = await openInstallation(ctx.store, {
      ...ctx.platform,
      roles: ctx.roles,
      rootKeyTexts: ['0fb1-thistle', 'D7E-thistle'],
    });

    invariant(installation.kind === 'opened', 'the installation opens');

    const started = await startHost(
      installation,
      buildTestPlan({ features: [ctx.orchard], ...scrubs }),
    );

    expect(started).toStrictEqual({
      kind: 'refused',
      reason: 'installation',
      detail:
        'the plan leaves the root key in what it scrubs: give rootKeyTexts to the secrets service, and pass its scrubText and scrubPayload in the plan',
    });
  },
);

test('#startHost refuses a plan that leaves in an event a root key that JSON escapes', async () => {
  const ctx = await setupTest();

  await ctx.create();

  const installation = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    rootKeyTexts: [String.raw`0fb1"thistle\fennel`],
  });

  invariant(installation.kind === 'opened', 'the installation opens');

  const started = await startHost(
    installation,
    buildTestPlan({ features: [ctx.orchard], scrubText: () => '' }),
  );

  expect(started).toMatchObject({ kind: 'refused', reason: 'installation' });
});

test('#startHost closes the store when it refuses a plan that leaves the root key in, or when a scrub throws', async () => {
  const ctx = await setupTest();

  const closed: string[] = [];

  await ctx.create();

  const open = async (name: string) => {
    const store = {
      ...ctx.store,
      close: () => {
        closed.push(name);

        return Promise.resolve();
      },
    };

    const installation = await openInstallation(store, {
      ...ctx.platform,
      roles: ctx.roles,
      rootKeyTexts: ['0fb1-thistle'],
    });

    invariant(installation.kind === 'opened', 'the installation opens');

    return installation;
  };

  const refused = await open('refused');
  const thrown = await open('thrown');

  await startHost(refused, buildTestPlan({ features: [ctx.orchard] }));

  const starting = startHost(
    thrown,
    buildTestPlan({
      features: [ctx.orchard],
      scrubText: () => {
        throw new Error('the secrets service is broken');
      },
    }),
  );

  await expect(starting).rejects.toThrow('the secrets service is broken');

  expect(closed).toStrictEqual(['refused', 'thrown']);
});
