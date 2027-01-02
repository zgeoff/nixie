import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { buildOwner } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { readInstallation } from '../test-utils/read-installation.ts';
import { buildTestPlan, startInstalledHost } from '../test-utils/start-installed-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { Actor, Feature } from '../types.ts';
import { createInstallation, createInstallationAt } from './create-installation.ts';
import type { Initialize } from './create-installation.ts';
import { openInstallation } from './open-installation.ts';
import { buildTestOrchard } from './test-utils/build-test-orchard.ts';
import { seedStartedSend } from './test-utils/seed-started-send.ts';

type Setup = Initialize<'owner' | 'assistant'>;

test('it installs and reopens a distribution with no named actors', async () => {
  const ctx = await setupTest();

  const opening = { ...ctx.opening, roles: {} };

  await createInstallation(ctx.store, { ...opening, build: () => ({ plan: ctx.plan }) });

  const installation = await openInstallation(ctx.store, { ...opening, rootKeyTexts: [] });

  invariant(installation.kind === 'opened');

  expect(installation.actors).toStrictEqual({});
});

async function setupTest() {
  const calls = { attempts: 0, probes: 0 };
  const orchard = buildTestOrchard({ calls, failsReset: false });

  const opened = await createTestStore(listOwnerSchemas([orchard]));

  const closes: string[] = [];

  const store = {
    ...opened,
    close: () => {
      closes.push('closed');

      return Promise.resolve();
    },
  };

  const opening = {
    keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
    clock: manualClock(0),
    ids: createTestIDs(),
    roles: { owner: 'Owner', assistant: 'Assistant' },
  };

  // A service whose owner keeps a table of its own, as the timers service does.
  const serviceCalls: string[] = [];

  const pantry = buildTestService({
    check: () => {
      serviceCalls.push('checked');

      return null;
    },
    start: () => {
      serviceCalls.push('started');

      return {};
    },
    key: 'pantry',
    owner: defineFeature<{ pantry_shelves: { shelf_id: string } }>()({
      name: 'pantry',
      subjects: {},
      migrations: [
        {
          name: 'create-shelves',
          up: async (db) => {
            await sql`CREATE TABLE pantry_shelves (shelf_id TEXT PRIMARY KEY) STRICT`.execute(db);
          },
        },
      ],
    }).feature({ operations: {} }),
  });

  const built: Readonly<Record<string, Actor>>[] = [];

  const creation = (initialize?: Setup) => ({
    ...opening,
    build: (actors: Readonly<Record<'owner' | 'assistant', Actor>>) => {
      built.push(actors);

      return {
        plan: buildTestPlan({ features: [orchard] }),
        ...(initialize === undefined ? {} : { initialize }),
      };
    },
  });

  return {
    calls,
    closes,
    built,
    plan: buildTestPlan({ features: [orchard] }),
    store,
    opening,
    create: (initialize?: Setup) => createInstallation(store, creation(initialize)),
    createWithPendingSend: (sendID: string) => {
      // Replay rebuilds the sends table. Seed after replay and before the startup sweep.
      const pending = buildTestService({
        key: 'outbox',
        start: () => ({
          ready: opened.withWriteTransaction((tx) => seedStartedSend(tx, sendID, 'orchard.post')),
        }),
      });

      return createInstallation(store, {
        ...opening,
        build: () => ({
          plan: { ...buildTestPlan({ features: [orchard] }), services: [pending.service] },
          initialize: waitForQuiet,
        }),
      });
    },

    // The pantry service's shelves, which a read refuses while the table is missing.
    readShelves: () =>
      opened.withReadTransaction((tx) =>
        buildOwner<{ pantry_shelves: { shelf_id: string } }>('pantry', [])
          .toTables(tx)
          .selectFrom('pantry_shelves')
          .select('shelf_id')
          .execute(),
      ),
    serviceCalls,
    createWithPantry: (initialize?: Setup) =>
      createInstallation(store, {
        ...opening,
        build: () => ({
          plan: { ...buildTestPlan({ features: [orchard] }), services: [pantry.service] },
          ...(initialize === undefined ? {} : { initialize }),
        }),
      }),
    createBeside: (shed: Feature, initialize: Setup) =>
      createInstallation(store, {
        ...creation(initialize),
        build: () => ({ plan: buildTestPlan({ features: [orchard, shed] }), initialize }),
      }),
    createKilledAfterStaging: () =>
      createInstallationAt(store, creation(), {
        afterStaging: () => Promise.reject(new Error('the install process was killed')),
      }),
    createKilledBeforeCommit: () =>
      createInstallationAt(store, creation(), {
        beforeCommit: () => Promise.reject(new Error('the install process was killed')),
      }),
    open: () =>
      openInstallation(store, {
        ...opening,
        rootKeyTexts: [],
      }),
    start: (...additional: Feature[]) =>
      startInstalledHost(store, { ...opening, features: [orchard, ...additional] }),
    seed: {
      summary: (summary: string) =>
        opened.withWriteTransaction(async (tx) => {
          await KERNEL_OWNER.toTables(tx)
            .updateTable('kernel_installation')
            .set({ summary })
            .execute();
        }),
    },
    readInstallation: () => readInstallation(opened),
    readTreeNames: () =>
      opened.withReadTransaction(async (tx) => {
        const rows = await buildOwner<{ orchard_trees: { tree_id: string; name: string } }>(
          'orchard',
          [],
        )
          .toTables(tx)
          .selectFrom('orchard_trees')
          .select('name')
          .orderBy('name')
          .execute();

        return rows.map((row) => row.name);
      }),
    readSendState: (sendID: string) =>
      opened.withReadTransaction(async (tx) => {
        const row = await KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_sends')
          .select('state')
          .where('send_id', '=', sendID)
          .executeTakeFirstOrThrow();

        return row.state;
      }),
  };
}

test('#createInstallation mints an actor for each role, builds the plan for them, and leaves an active installation it closes', async () => {
  const ctx = await setupTest();
  const created = await ctx.create();
  const installation = await ctx.readInstallation();

  expect({ created, built: ctx.built, installation, closes: ctx.closes }).toStrictEqual({
    created: {
      kind: 'created',
      id: expect.any(String),
      actors: {
        owner: { id: expect.any(String), label: 'Owner' },
        assistant: { id: expect.any(String), label: 'Assistant' },
      },
    },
    built: [created.kind === 'created' ? created.actors : {}],
    installation: {
      installationID: created.kind === 'created' ? created.id : 'none',
      state: 'active',
      createdAtMs: 0,
      activatedAtMs: 0,
      summary: null,
    },
    closes: ['closed'],
  });
});

test('#createInstallation without starter actions refuses a missing capability row', async () => {
  const ctx = await setupTest();

  const capabilities = ctx.plan.capabilities;
  const rows = capabilities.rows.filter((name) => name !== 'orchard.plant');

  const created = await createInstallation(ctx.store, {
    ...ctx.opening,
    build: () => ({ plan: { ...ctx.plan, capabilities: { ...capabilities, rows } } }),
  });

  expect(created).toStrictEqual({
    kind: 'refused',
    reason: 'capabilities',
    detail: 'the capabilities table has no row for orchard.plant',
  });

  const installation = await ctx.readInstallation();

  expect(installation?.state).toBe('staged');
});

test('#createInstallation without starter actions refuses an undeclared wake type', async () => {
  const ctx = await setupTest();

  const kit = defineFeature()({ name: 'shed', subjects: {}, migrations: [] });

  const shed = kit.feature({
    operations: {},
    workers: [
      kit.worker({
        name: 'sweeper',
        everyMs: 60_000,
        wakesOn: { subjectTypes: ['shed.floor'] },
        work: () => Promise.resolve(),
      }),
    ],
  });

  const created = await createInstallation(ctx.store, {
    ...ctx.opening,
    build: () => ({ plan: buildTestPlan({ features: [shed] }) }),
  });

  expect(created).toStrictEqual({
    kind: 'refused',
    reason: 'installation',
    detail:
      'the worker shed/sweeper wakes on the subject type shed.floor, which no installed feature or service declares',
  });

  const installation = await ctx.readInstallation();

  expect(installation?.state).toBe('staged');
});

test('#createInstallation without starter actions refuses an outside worker named for an effect', async () => {
  const ctx = await setupTest();

  const kit = defineFeature()({ name: 'studio', subjects: {}, migrations: [] });

  const publish = kit.operation({
    description: 'Publishes a recording.',
    input: z.object({}),
    output: z.null(),
    effects: ['studio.notify'],
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Publish the recording.', fields: [] }),
    apply: () => done(null),
  });

  const studio = kit.feature({
    operations: { 'studio.publish': publish },
    workers: [
      kit.worker({
        name: 'notify',
        everyMs: 60_000,
        reaches: () => [{ origin: 'https://studio.example' }],
        work: () => Promise.resolve(),
      }),
    ],
  });

  const created = await createInstallation(ctx.store, {
    ...ctx.opening,
    build: () => ({ plan: buildTestPlan({ features: [studio] }) }),
  });

  expect(created).toStrictEqual({
    kind: 'refused',
    reason: 'installation',
    detail: 'studio.notify names work that goes outside and an operation; rename one of them',
  });

  const installation = await ctx.readInstallation();

  expect(installation?.state).toBe('staged');
});

test('#createInstallation without starter actions refuses a missing policy', async () => {
  const ctx = await setupTest();

  const plan = Object.assign(ctx.plan, { policy: null });

  const created = await createInstallation(ctx.store, {
    ...ctx.opening,
    build: () => ({ plan }),
  });

  expect(created).toStrictEqual({
    kind: 'refused',
    reason: 'installation',
    detail: 'start needs a policy',
  });

  const installation = await ctx.readInstallation();

  expect(installation?.state).toBe('staged');
});

test('#createInstallation refuses a store that is already installed', async () => {
  const ctx = await setupTest();

  await ctx.create();

  const again = await ctx.create();

  expect(again).toStrictEqual({
    kind: 'refused',
    reason: 'already-installed',
    detail: expect.stringMatching(/^installation \S+ exists$/u),
  });
});

test('#createInstallation runs setup actions in order as an installation role', async () => {
  const ctx = await setupTest();

  const results: unknown[] = [];

  await ctx.create(async (act) => {
    const planted = await act('owner', 'orchard.plant', { name: 'quince' });

    results.push(planted);

    const second = await act('owner', 'orchard.plant', { name: 'medlar' });

    results.push(second);
  });

  const names = await ctx.readTreeNames();

  expect({ results, names }).toStrictEqual({
    results: [
      {
        kind: 'done',
        actionID: expect.any(String),
        value: { treeID: expect.any(String) },
        sources: [{ type: 'orchard.tree', id: expect.any(String) }],
        changed: 'quince',
      },
      {
        kind: 'done',
        actionID: expect.any(String),
        value: { treeID: expect.any(String) },
        sources: [{ type: 'orchard.tree', id: expect.any(String) }],
        changed: 'medlar',
      },
    ],
    names: ['medlar', 'quince'],
  });
});

test('#createInstallation makes operations that declare sends unreachable during setup', async () => {
  const ctx = await setupTest();

  const results: unknown[] = [];

  await ctx.create(async (act) => {
    const posted = await act('owner', 'orchard.post', { text: 'the quince is ripe' });

    results.push(posted);
  });

  expect({ results, calls: ctx.calls }).toStrictEqual({
    results: [{ kind: 'unreachable', operation: 'orchard.post' }],
    calls: { attempts: 0, probes: 0 },
  });
});

test('#createInstallation lets setup act while two installed operations share a tool name', async () => {
  const ctx = await setupTest();

  const kit = defineFeature<Record<string, never>>()({
    name: 'shed',
    subjects: {},
    migrations: [],
  });

  const open = kit.operation({
    description: 'Opens the shed.',
    toolName: 'shed_open',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Open the shed.', fields: [] }),
    apply: () => done(null),
  });

  const shed = kit.feature({ operations: { 'shed.open': open, 'shed.unlock': open } });
  const results: unknown[] = [];

  await ctx.createBeside(shed, async (act) => {
    const planted = await act('owner', 'orchard.plant', { name: 'quince' });

    results.push(planted.kind);
  });

  expect(results).toStrictEqual(['done']);
});

test('#createInstallation keeps a worker idle until the first normal start', async () => {
  const ctx = await setupTest();

  const kit = defineFeature()({ name: 'shed', subjects: {}, migrations: [] });
  let rounds = 0;

  const shed = kit.feature({
    operations: {},
    workers: [
      kit.worker({
        name: 'sweeper',
        everyMs: 60_000,
        work: () => {
          rounds += 1;

          return Promise.resolve();
        },
      }),
    ],
  });

  await ctx.createBeside(shed, waitForQuiet);

  const duringSetup = rounds;

  const started = await ctx.start(shed);

  invariant(started.kind === 'started');
  onTestFinished(() => started.host.stop({ graceMs: 0 }));

  await waitForQuiet();

  expect({ duringSetup, rounds }).toStrictEqual({ duringSetup: 0, rounds: 1 });
});

test('#createInstallation leaves a pending send untouched during setup', async () => {
  const ctx = await setupTest();

  await ctx.createWithPendingSend('send-seeded-1');

  const state = await ctx.readSendState('send-seeded-1');

  expect({ state, calls: ctx.calls }).toStrictEqual({
    state: 'attempting',
    calls: { attempts: 0, probes: 0 },
  });
});

test('#createInstallation leaves the store staged when a later setup action throws', async () => {
  const ctx = await setupTest();

  const creating = ctx.create(async (act) => {
    await act('owner', 'orchard.plant', { name: 'quince' });

    throw new Error('the second setup action found a broken row');
  });

  await expect(creating).rejects.toThrowWithMessage(
    Error,
    'the second setup action found a broken row',
  );

  const opened = await ctx.open();

  expect({ opened, closes: ctx.closes }).toStrictEqual({
    opened: {
      kind: 'refused',
      reason: 'staged',
      detail:
        'installation stopped before activation. Keep the staged file and retry the install at a new path',
    },
    closes: ['closed'],
  });
});

test.each([
  { point: 'after staging', name: 'createKilledAfterStaging' },
  { point: 'before the commit', name: 'createKilledBeforeCommit' },
] as const)(
  '#createInstallation killed $point leaves a store that every start refuses',
  async (row) => {
    const ctx = await setupTest();

    await ctx[row.name]().catch(() => null);

    const started = await ctx.start();

    expect(started).toStrictEqual({
      kind: 'refused',
      reason: 'staged',
      detail:
        'installation stopped before activation. Keep the staged file and retry the install at a new path',
    });
  },
);

test('#createInstallation checks each service once before running setup', async () => {
  const ctx = await setupTest();

  await ctx.createWithPantry(() => Promise.resolve());

  expect(ctx.serviceCalls).toStrictEqual(['checked', 'started']);
});

test('#createInstallation migrates each service owner before activation', async () => {
  const ctx = await setupTest();
  const created = await ctx.createWithPantry();

  expect({
    created: created.kind,
    shelves: await ctx.readShelves(),
    serviceCalls: ctx.serviceCalls,
  }).toStrictEqual({
    serviceCalls: ['checked'],
    created: 'created',
    shelves: [],
  });
});

test('#start sweeps a started send left on the staged store after activation', async () => {
  const ctx = await setupTest();

  await ctx.createWithPendingSend('send-seeded-1');

  const started = await ctx.start();

  invariant(started.kind === 'started');

  await started.host.stop({ graceMs: 0 });

  const state = await ctx.readSendState('send-seeded-1');

  expect(state).toBe('unknown');
});

test('#openInstallation keeps the actors and summary of an existing migrated store', async () => {
  const ctx = await setupTest();
  const created = await ctx.create();

  const summary = '{ "archive": 7, "unknown": [true] }';

  await ctx.seed.summary(summary);

  const opened = await ctx.open();
  const installation = await ctx.readInstallation();

  expect({
    actors: opened.kind === 'opened' && opened.actors,
    summary: installation?.summary,
  }).toStrictEqual({
    actors: created.kind === 'created' && created.actors,
    summary,
  });
});

test('#createInstallation prevents a retained operation from writing after activation', async () => {
  const ctx = await setupTest();

  const captured: { act?: Parameters<Setup>[0] } = {};

  await ctx.create((act) => {
    captured.act = act;

    return Promise.resolve();
  });

  invariant(captured.act);

  const result = await captured.act('owner', 'orchard.plant', { name: 'quince' });
  const names = await ctx.readTreeNames();

  expect({ result: result.kind, names }).toStrictEqual({ result: 'stopped', names: [] });
});
