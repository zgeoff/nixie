import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { buildOwner } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { sql } from 'kysely';
import { allowAll } from '../authoring/allow-all.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { startHost } from '../host/start-host.ts';
import type { StartOptions } from '../host/start-host.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import type { ActorRole, AnyFeature, HostPlan, ImportedActor, Service } from '../types.ts';
import { activateImport } from './activate-import.ts';
import { stageImport, stageImportAt } from './stage-import.ts';
import { buildTestOrchard } from './test-utils/build-test-orchard.ts';
import { seedStartedSend } from './test-utils/seed-started-send.ts';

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

  const buildPlan = (
    actors: readonly ActorRole[],
    services: readonly Service[] = [],
  ): HostPlan<readonly AnyFeature[]> => ({
    services,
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
    const started = await startHost(buildPlan(actors), options);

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

  const actAsOwner = (
    host: Awaited<ReturnType<typeof startOrThrow>>,
    operation: 'orchard.plant' | 'orchard.post',
    input: unknown,
  ) => {
    const owner = host.actors.get('owner');

    if (owner === undefined) {
      throw new Error('the host has no owner');
    }

    return host.capabilityAllExcept(owner, []).actUnchecked(operation, input);
  };

  return {
    calls,
    closes,
    start,
    startOrThrow,
    stageOrThrow,
    actAsOwner,
    stage: (imported: readonly ImportedActor[]) => stageImport(buildPlan(roles), imported),
    stageWithPantry: (imported: readonly ImportedActor[]) =>
      stageImport(buildPlan(roles, [pantry.service]), imported),

    // The pantry service's shelves, which a read refuses while the table is missing.
    readShelves: () =>
      store.withReadTransaction((tx) =>
        buildOwner<{ pantry_shelves: { shelf_id: string } }>('pantry', [])
          .toTables(tx)
          .selectFrom('pantry_shelves')
          .select('shelf_id')
          .execute(),
      ),
    stageCrashingAfterMigrations: (imported: readonly ImportedActor[]) =>
      stageImportAt(buildPlan(roles), imported, {
        afterMigrations: () => Promise.reject(new Error('the import process was killed')),
      }),
    activate: () =>
      activateImport(buildPlan(roles), { sourceFingerprint: 'source-41', manifest: {} }),
    importTree: (staged: Awaited<ReturnType<typeof stageOrThrow>>, treeID: string, name: string) =>
      staged.write((tx, log) =>
        importEvents(tx, log, [
          {
            eventID: `event-${treeID}`,
            atMs: 0,
            actorID: 'actor-owner-5c1e',
            kind: 'orchard.tree-planted',
            subject: { type: 'orchard.tree', id: treeID },
            content: { kind: 'present', payload: { name } },
          },
        ]),
      ),
    readTreeNames: () =>
      store.withReadTransaction(async (tx) => {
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
      store.withReadTransaction(async (tx) => {
        const row = await KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_sends')
          .select('state')
          .where('send_id', '=', sendID)
          .executeTakeFirstOrThrow();

        return row.state;
      }),

    seed: {
      startedSend: (staged: Awaited<ReturnType<typeof stageOrThrow>>, sendID: string) =>
        staged.write((tx) => seedStartedSend(tx, sendID, 'orchard.post')),
    },
  };
}

test('#stageImport writes the imported actors and appends no event', async () => {
  const ctx = await setupTest();

  const staged = await ctx.stageOrThrow([
    { role: 'owner', id: 'actor-owner-5c1e', label: 'Owner' },
    { role: 'assistant', id: 'actor-assistant-9d02', label: 'Assistant' },
  ]);

  const events = await staged.read((tx, log) => log.read(tx, {}));

  expect({ actors: Object.fromEntries(staged.actors), events }).toStrictEqual({
    actors: {
      owner: { id: 'actor-owner-5c1e', label: 'Owner' },
      assistant: { id: 'actor-assistant-9d02', label: 'Assistant' },
    },
    events: [],
  });
});

test("#stageImport migrates the tables of each service the plan turns on, so the import can write a service's rows", async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageWithPantry([]);

  expect({ staged: staged.kind, shelves: await ctx.readShelves() }).toStrictEqual({
    staged: 'staged',
    shelves: [],
  });
});

test('#start refuses a staged store on a plain start and on every restart, and closes it each time', async () => {
  const ctx = await setupTest();

  await ctx.stageOrThrow([{ role: 'owner', id: 'actor-owner-5c1e', label: 'Owner' }]);

  const first = await ctx.start({});
  const again = await ctx.start({});
  const install = await ctx.start({ mode: 'install' });

  const refusal = {
    kind: 'refused',
    reason: 'staged',
    detail:
      'an install or import staged this store and never finished; move the file aside, then run the install or import again',
  } as const;

  expect({ first, again, install, closes: ctx.closes }).toStrictEqual({
    first: refusal,
    again: refusal,
    install: refusal,
    closes: ['closed', 'closed', 'closed'],
  });
});

test('#stageImport refuses a store that is already staged', async () => {
  const ctx = await setupTest();

  await ctx.stageOrThrow([]);

  const again = await ctx.stage([]);

  expect(again).toStrictEqual({
    kind: 'refused',
    reason: 'staged',
    detail:
      'an install or import staged this store and never finished; move the file aside, then run the install or import again',
  });
});

test('#stageImport refuses a store that is already installed', async () => {
  const ctx = await setupTest();
  const installed = await ctx.startOrThrow({ mode: 'install' });

  await installed.stop();

  const staged = await ctx.stage([]);

  expect(staged).toStrictEqual({
    kind: 'refused',
    reason: 'already-installed',
    detail: expect.stringMatching(/^installation \S+ exists$/u),
  });
});

test('#stageImport killed after migrating leaves a store that a start refuses and a new import stages', async () => {
  const ctx = await setupTest();

  await ctx.stageCrashingAfterMigrations([]).catch(() => null);

  const started = await ctx.start({});
  const staged = await ctx.stage([]);

  expect({ started, staged: staged.kind }).toStrictEqual({
    started: {
      kind: 'refused',
      reason: 'not-installed',
      detail: 'the store holds no installation; install it first',
    },
    staged: 'staged',
  });
});

test('#write refuses once the import is activated', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);

  await ctx.activate();

  expect(staged.write(() => Promise.resolve(null))).rejects.toThrowWithMessage(
    Error,
    'the import is no longer staged; start the installation instead',
  );
});

test('#start in conversion mode runs an operation that sends nothing, as the imported owner', async () => {
  const ctx = await setupTest();

  await ctx.stageOrThrow([{ role: 'owner', id: 'actor-owner-5c1e', label: 'Owner' }]);

  const host = await ctx.startOrThrow({ mode: 'conversion' });
  const planted = await ctx.actAsOwner(host, 'orchard.plant', { name: 'quince' });

  expect(planted).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { treeID: expect.any(String) },
    sources: [{ type: 'orchard.tree', id: expect.any(String) }],
  });
});

test('#start in conversion mode answers unreachable for an operation that declares a send, and attempts nothing', async () => {
  const ctx = await setupTest();

  await ctx.stageOrThrow([]);

  const host = await ctx.startOrThrow({ mode: 'conversion' });
  const posted = await ctx.actAsOwner(host, 'orchard.post', { text: 'the quince is ripe' });

  expect({ posted, calls: ctx.calls }).toStrictEqual({
    posted: { kind: 'unreachable', operation: 'orchard.post' },
    calls: { attempts: 0, probes: 0 },
  });
});

test('#start in conversion mode leaves a started send as it was, with no sweep and no probe', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);

  await ctx.seed.startedSend(staged, 'send-seeded-1');

  const host = await ctx.startOrThrow({ mode: 'conversion' });

  await host.stop();

  const state = await ctx.readSendState('send-seeded-1');

  expect({ state, calls: ctx.calls }).toStrictEqual({
    state: 'attempting',
    calls: { attempts: 0, probes: 0 },
  });
});

test('#start after activation sweeps the started send that conversion left alone', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);

  await ctx.seed.startedSend(staged, 'send-seeded-1');
  await ctx.activate();

  const host = await ctx.startOrThrow({});

  await host.stop();

  const state = await ctx.readSendState('send-seeded-1');

  expect(state).toBe('unknown');
});

test('#start refuses conversion mode on an activated store', async () => {
  const ctx = await setupTest();

  await ctx.stageOrThrow([]);
  await ctx.activate();

  const started = await ctx.start({ mode: 'conversion' });

  expect(started).toStrictEqual({
    kind: 'refused',
    reason: 'not-staged',
    detail: 'the import is activated; start the installation instead',
  });
});

test('#start after activation keeps the projection rows that the import folded on the staged store', async () => {
  const ctx = await setupTest();

  const staged = await ctx.stageOrThrow([
    { role: 'owner', id: 'actor-owner-5c1e', label: 'Owner' },
  ]);

  await ctx.importTree(staged, 'tree-imported-1', 'medlar');
  await ctx.activate();

  const host = await ctx.startOrThrow({});

  await ctx.actAsOwner(host, 'orchard.plant', { name: 'quince' });

  const names = await ctx.readTreeNames();

  expect(names).toStrictEqual(['medlar', 'quince']);
});
