import { expect, expectTypeOf, onTestFinished, test } from 'bun:test';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { startHost } from '../host/start-host.ts';
import { buildMarket } from '../test-utils/build-market.ts';
import { buildTestCapabilities } from '../test-utils/build-test-capabilities.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { buildTestPlan } from '../test-utils/start-installed-host.ts';
import type { Feature, LogFields, TableFacts } from '../types.ts';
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
    beforeUpgrade: null,
    endUpgrade: null,
  };

  const orchard = buildTestOrchard({ calls: { attempts: 0, probes: 0 }, failsReset: false });

  return {
    store,
    roles,
    platform,

    // Records the copy as it is made, and the end of the upgrade as it ends.
    buildUpgrade: (steps: string[]) => ({
      beforeUpgrade: () => {
        steps.push('copied');

        return Promise.resolve(null);
      },
      endUpgrade: () => {
        steps.push('ended');

        return Promise.resolve();
      },
    }),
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

    // Starts a feature that is new to the store, so the start upgrades it, whose worker records
    // each round it begins. Each line of the host's log goes to lines.
    startWithWorker: async (
      installation: OpenedInstallation,
      steps: string[],
      lines: LogFields[],
    ) => {
      const kit = defineFeature()({ name: 'shed', subjects: {}, migrations: [] });

      const shed = kit.feature({
        operations: {},
        workers: [
          kit.worker({
            name: 'sweeper',
            everyMs: 60_000,
            work: () => {
              steps.push('worker');

              return Promise.resolve();
            },
          }),
        ],
      });

      const plan = buildTestPlan({
        features: [orchard, shed],
        log: (event, fields) => {
          lines.push({ event, ...fields });
        },
      });

      const started = await startHost(installation, plan);

      if (started.kind === 'started') {
        onTestFinished(() => started.host.stop({ graceMs: 0 }));
      }

      return started;
    },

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
    createOlderInstallation: async () => {
      const schemas = listOwnerSchemas([]);

      const olderSchemas = schemas.map((owner) => ({
        ...owner,
        migrations: owner.migrations.slice(0, -1),
      }));

      const olderStore = {
        ...store,
        readMigrations: () => store.readMigrations(olderSchemas),
        runMigrations: (_owners, atMs) => store.runMigrations(olderSchemas, atMs),
      } satisfies typeof store;

      const created = await createInstallation(olderStore, {
        ...platform,
        roles,
        build: () => ({ plan: buildTestPlan({ features: [] }) }),
      });

      invariant(created.kind === 'created', 'the older store did not install');

      return { store: olderStore, schemas };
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

test('#openInstallation leaves the older store readable when its root key does not match', async () => {
  const ctx = await setupTest();
  const olderInstallation = await ctx.createOlderInstallation();
  const pending = await ctx.store.readMigrations(olderInstallation.schemas);

  const steps: string[] = [];

  const refused = await openInstallation(ctx.store, {
    ...ctx.platform,
    ...ctx.buildUpgrade(steps),
    roles: ctx.roles,
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(9)),
  });

  const after = await ctx.store.readMigrations(olderInstallation.schemas);

  const older = await openInstallation(olderInstallation.store, {
    ...ctx.platform,
    roles: ctx.roles,
  });

  expect({
    refused,
    after,
    steps,
    older: older.kind === 'refused' ? older.reason : older.kind,
  }).toStrictEqual({
    refused: {
      kind: 'refused',
      reason: 'key',
      detail: 'the root key is not the one this log was made with',
    },
    after: { ...pending, pending: 2 },
    steps: [],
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

test('#openInstallation copies the store once before an upgrade, whether the kernel or a feature changes it, and ends the upgrade once the host is whole', async () => {
  const ctx = await setupTest();
  const olderInstallation = await ctx.createOlderInstallation();

  const steps: string[] = [];
  const copiedPending: number[] = [];
  const upgrade = ctx.buildUpgrade(steps);

  const installation = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    ...upgrade,
    beforeUpgrade: async () => {
      const migrations = await ctx.store.readMigrations(olderInstallation.schemas);

      copiedPending.push(migrations.pending);

      return upgrade.beforeUpgrade();
    },
  });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  const whileOpen = [...steps];

  const afterOpen = await ctx.store.readMigrations(olderInstallation.schemas);

  await ctx.startOrchard(installation);

  expect({
    copiedPending,
    pendingAfterOpen: afterOpen.pending,
    whileOpen,
    afterStart: steps,
  }).toStrictEqual({
    copiedPending: [2],
    pendingAfterOpen: 0,
    whileOpen: ['copied'],
    afterStart: ['copied', 'ended'],
  });
});

test('#openInstallation passes on the refusal of an upgrade that has no room, and migrates nothing', async () => {
  const ctx = await setupTest();

  await ctx.create();

  const refusal = { kind: 'refused', reason: 'no-room', detail: 'the shed is full' } as const;
  const migrated: string[] = [];

  const installation = await openInstallation(
    {
      ...ctx.store,
      readMigrations: () => Promise.resolve({ ran: 1, pending: 1, refusal: null }),
      runMigrations: (...given) => {
        migrated.push('migrated');

        return ctx.store.runMigrations(...given);
      },
    },
    { ...ctx.platform, roles: ctx.roles, beforeUpgrade: () => Promise.resolve(refusal) },
  );

  expect({ installation, migrated }).toStrictEqual({ installation: refusal, migrated: [] });
});

test('#startHost passes on the refusal of a rebuild that has no room, and rebuilds nothing', async () => {
  const ctx = await setupTest();

  const refusal = { kind: 'refused', reason: 'no-room', detail: 'the shed is full' } as const;

  await ctx.create();

  // Only the features' migrations are left to run, so the installation opens.
  const installation = await openInstallation(
    {
      ...ctx.store,
      readMigrations: (schemas) =>
        Promise.resolve({
          ran: 1,
          pending: schemas.some((schema) => schema.name === 'shed') ? 1 : 0,
          refusal: null,
        }),
    },
    { ...ctx.platform, roles: ctx.roles, beforeUpgrade: () => Promise.resolve(refusal) },
  );

  invariant(installation.kind === 'opened', 'the store needs no upgrade for the kernel');

  const before = await ctx.readProjections();
  const refused = await ctx.startWithWorker(installation, [], []);
  const after = await ctx.readProjections();

  expect({ refused, after }).toStrictEqual({ refused: refusal, after: before });
});

test('#startHost never ends the upgrade when the start fails', async () => {
  const ctx = await setupTest();

  const steps: string[] = [];

  await ctx.create();

  const installation = await openInstallation(
    { ...ctx.store, readMigrations: () => Promise.resolve({ ran: 1, pending: 1, refusal: null }) },
    {
      ...ctx.platform,
      roles: ctx.roles,
      ...ctx.buildUpgrade(steps),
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
    build: () => ({ plan: buildTestPlan({ features: [] }) }),
  });

  const installation = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    ...ctx.buildUpgrade(steps),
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

test('#startHost refuses a table with no row for an installed operation, names it, and changes nothing in the store', async () => {
  const ctx = await setupTest();

  const steps: string[] = [];

  await ctx.installEmpty();

  const installation = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    ...ctx.buildUpgrade(steps),
  });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  const table = buildTestCapabilities([ctx.orchard]);

  const refused = await ctx.startWithTable(installation, [ctx.orchard], {
    ...table,
    rows: table.rows.filter((row) => row !== 'orchard.post'),
  });

  const whileRefused = [...steps];

  const fixed = await ctx.startWithTable(installation, [ctx.orchard], table);

  expect({ refused, whileRefused, fixed: fixed.kind, afterStart: steps }).toStrictEqual({
    refused: {
      kind: 'refused',
      reason: 'capabilities',
      detail: 'the capabilities table has no row for orchard.post',
    },
    whileRefused: [],
    fixed: 'started',
    afterStart: ['copied', 'ended'],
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

test('#startHost ends the upgrade before the first worker does its work', async () => {
  const ctx = await setupTest();

  const steps: string[] = [];

  await createInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    build: () => ({ plan: buildTestPlan({ features: [] }) }),
  });

  const installation = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    ...ctx.buildUpgrade(steps),
  });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  await ctx.startWithWorker(installation, steps, []);

  await waitFor(() => {
    expect(steps).toContain('worker');
  });

  expect(steps).toStrictEqual(['copied', 'ended', 'worker']);
});

test('#startHost reports an upgrade whose end step throws, and still starts and runs the host', async () => {
  const ctx = await setupTest();

  const steps: string[] = [];
  const lines: LogFields[] = [];

  await createInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    build: () => ({ plan: buildTestPlan({ features: [] }) }),
  });

  const installation = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    endUpgrade: () => Promise.reject(new Error('the copy folder is read-only')),
  });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  const started = await ctx.startWithWorker(installation, steps, lines);

  await waitFor(() => {
    expect(steps).toContain('worker');
  });

  expect({ started: started.kind, lines }).toStrictEqual({
    started: 'started',
    lines: [{ event: 'kernel.upgrade_end_failed', error: 'Error' }],
  });
});

test('#openInstallation makes no copy on a start with nothing to migrate, and the start still ends any upgrade an earlier start left', async () => {
  const ctx = await setupTest();

  const steps: string[] = [];

  await ctx.create();

  const installation = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    ...ctx.buildUpgrade(steps),
  });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  await ctx.startOrchard(installation);

  expect(steps).toStrictEqual(['ended']);
});

test('#startHost ends an earlier upgrade before the first worker does its work on a start with nothing to migrate', async () => {
  const ctx = await setupTest();

  const steps: string[] = [];

  await ctx.create();

  const installation = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    ...ctx.buildUpgrade(steps),
  });

  if (installation.kind !== 'opened') {
    throw new Error(installation.detail);
  }

  await ctx.startWithWorker(installation, steps, []);

  await waitFor(() => {
    expect(steps).toContain('worker');
  });

  expect(steps).toStrictEqual(['ended', 'worker']);
});

test('#openInstallation takes no opening that leaves out the root key, or what happens around an upgrade', () => {
  expectTypeOf<Omit<Opening, 'rootKeyTexts'>>().not.toExtend<Opening>();
  expectTypeOf<Omit<Opening, 'beforeUpgrade'>>().not.toExtend<Opening>();
  expectTypeOf<Omit<Opening, 'endUpgrade'>>().not.toExtend<Opening>();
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
