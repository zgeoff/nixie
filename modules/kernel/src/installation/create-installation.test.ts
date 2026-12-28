import { expect, test } from 'bun:test';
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
import { buildTestPlan, startInstalledHost } from '../test-utils/start-installed-host.ts';
import type { Actor, Feature } from '../types.ts';
import { createInstallation, createInstallationAt } from './create-installation.ts';
import type { Import, ImportInto } from './create-installation.ts';
import { openInstallation } from './open-installation.ts';
import { readInstallation } from './read-installation.ts';
import { buildTestOrchard } from './test-utils/build-test-orchard.ts';
import { seedStartedSend } from './test-utils/seed-started-send.ts';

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
  const pantry = buildTestService({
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

  const creation = (imports: readonly Import<'owner' | 'assistant'>[]) => ({
    ...opening,
    build: (actors: Readonly<Record<'owner' | 'assistant', Actor>>) => {
      built.push(actors);

      return { plan: buildTestPlan({ features: [orchard] }), imports };
    },
  });

  return {
    calls,
    closes,
    built,
    create: (imports: readonly Import<'owner' | 'assistant'>[]) =>
      createInstallation(store, creation(imports)),

    // The pantry service's shelves, which a read refuses while the table is missing.
    readShelves: () =>
      opened.withReadTransaction((tx) =>
        buildOwner<{ pantry_shelves: { shelf_id: string } }>('pantry', [])
          .toTables(tx)
          .selectFrom('pantry_shelves')
          .select('shelf_id')
          .execute(),
      ),
    createWithPantry: () =>
      createInstallation(store, {
        ...opening,
        build: () => ({
          plan: buildTestPlan({ features: [orchard], services: [pantry.service] }),
          imports: [],
        }),
      }),
    createBeside: (shed: Feature, imports: readonly Import<'owner' | 'assistant'>[]) =>
      createInstallation(store, {
        ...creation(imports),
        build: () => ({ plan: buildTestPlan({ features: [orchard, shed] }), imports }),
      }),
    createKilledAfterStaging: () =>
      createInstallationAt(store, creation([]), {
        afterStaging: () => Promise.reject(new Error('the install process was killed')),
      }),
    createKilledBeforeCommit: () =>
      createInstallationAt(store, creation([]), {
        beforeCommit: () => Promise.reject(new Error('the install process was killed')),
      }),
    open: () =>
      openInstallation(store, {
        ...opening,
        rootKeyTexts: [],
        beforeUpgrade: null,
        endUpgrade: null,
      }),
    start: () => startInstalledHost(store, { ...opening, features: [orchard] }),
    seed: {
      importSummary: () =>
        opened.withWriteTransaction(async (tx) => {
          await KERNEL_OWNER.toTables(tx)
            .updateTable('kernel_installation')
            .set({
              summary: JSON.stringify({ sourceFingerprint: 'source-41', manifest: { rows: 3 } }),
            })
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
  const created = await ctx.create([]);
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

test('#createInstallation refuses a store that is already installed', async () => {
  const ctx = await setupTest();

  await ctx.create([]);

  const again = await ctx.create([]);

  expect(again).toStrictEqual({
    kind: 'refused',
    reason: 'already-installed',
    detail: expect.stringMatching(/^installation \S+ exists$/u),
  });
});

test('#createInstallation runs each import in order, and an import acts as a role of the installation', async () => {
  const ctx = await setupTest();

  const results: unknown[] = [];

  await ctx.create([
    async (into) => {
      const planted = await into.act('owner', 'orchard.plant', { name: 'quince' });

      results.push(planted);
    },
    async (into) => {
      const planted = await into.act('owner', 'orchard.plant', { name: 'medlar' });

      results.push(planted);
    },
  ]);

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

test('#createInstallation answers an import unreachable for an operation that declares a send, and attempts nothing', async () => {
  const ctx = await setupTest();

  const results: unknown[] = [];

  await ctx.create([
    async (into) => {
      const posted = await into.act('owner', 'orchard.post', { text: 'the quince is ripe' });

      results.push(posted);
    },
  ]);

  expect({ results, calls: ctx.calls }).toStrictEqual({
    results: [{ kind: 'unreachable', operation: 'orchard.post' }],
    calls: { attempts: 0, probes: 0 },
  });
});

test('#createInstallation lets an import act while two installed operations share a tool name', async () => {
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

  await ctx.createBeside(shed, [
    async (into) => {
      const planted = await into.act('owner', 'orchard.plant', { name: 'quince' });

      results.push(planted.kind);
    },
  ]);

  expect(results).toStrictEqual(['done']);
});

test('#createInstallation leaves a started send that an import wrote as it was, with no sweep and no probe', async () => {
  const ctx = await setupTest();

  await ctx.create([
    (into) => into.write((tx) => seedStartedSend(tx, 'send-seeded-1', 'orchard.post')),
  ]);

  const state = await ctx.readSendState('send-seeded-1');

  expect({ state, calls: ctx.calls }).toStrictEqual({
    state: 'attempting',
    calls: { attempts: 0, probes: 0 },
  });
});

test('#createInstallation passes on the throw of an import after another ran, and leaves a store that every open refuses', async () => {
  const ctx = await setupTest();

  const creating = ctx.create([
    async (into) => {
      await into.act('owner', 'orchard.plant', { name: 'quince' });
    },
    () => Promise.reject(new Error('the second import found a broken row')),
  ]);

  await expect(creating).rejects.toThrowWithMessage(Error, 'the second import found a broken row');

  const opened = await ctx.open();

  expect({ opened, closes: ctx.closes }).toStrictEqual({
    opened: {
      kind: 'refused',
      reason: 'staged',
      detail:
        'an install or import staged this store and never finished; move the file aside, then run the install or import again',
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
        'an install or import staged this store and never finished; move the file aside, then run the install or import again',
    });
  },
);

test('#createInstallation migrates each service owner before activation', async () => {
  const ctx = await setupTest();
  const created = await ctx.createWithPantry();

  expect({ created: created.kind, shelves: await ctx.readShelves() }).toStrictEqual({
    created: 'created',
    shelves: [],
  });
});

test('#start sweeps a started send left on the staged store after activation', async () => {
  const ctx = await setupTest();

  await ctx.create([
    (into) => into.write((tx) => seedStartedSend(tx, 'send-seeded-1', 'orchard.post')),
  ]);

  const started = await ctx.start();

  invariant(started.kind === 'started');

  await started.host.stop({ graceMs: 0 });

  const state = await ctx.readSendState('send-seeded-1');

  expect(state).toBe('unknown');
});

test('#openInstallation keeps the actors and summary of an existing migrated store', async () => {
  const ctx = await setupTest();
  const created = await ctx.create([]);

  await ctx.seed.importSummary();

  const opened = await ctx.open();
  const installation = await ctx.readInstallation();

  expect({
    actors: opened.kind === 'opened' && opened.actors,
    summary: installation?.summary,
  }).toStrictEqual({
    actors: created.kind === 'created' && created.actors,
    summary: { sourceFingerprint: 'source-41', manifest: { rows: 3 } },
  });
});

test('#createInstallation refuses a staged write after activation', async () => {
  const ctx = await setupTest();

  const captured: { into?: ImportInto<'owner' | 'assistant'> } = {};

  await ctx.create([
    (into) => {
      captured.into = into;

      return Promise.resolve();
    },
  ]);

  invariant(captured.into);

  await expect(captured.into.write(() => Promise.resolve(null))).rejects.toThrow();
});
