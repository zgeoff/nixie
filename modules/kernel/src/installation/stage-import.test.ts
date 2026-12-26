import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { buildOwner } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { sql } from 'kysely';
import type { Store } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import { capabilityAllExcept } from '../test-utils/capability-all-except.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { buildTestPlan, startInstalledHost } from '../test-utils/start-installed-host.ts';
import type { ImportedActor, Service } from '../types.ts';
import { activateImport } from './activate-import.ts';
import { createInstallation } from './create-installation.ts';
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

  const kept: Store = {
    ...store,
    close: () => {
      closes.push('closed');

      return Promise.resolve();
    },
  };

  const opening = {
    keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
    clock,
    ids,
    roles: { owner: 'Owner', assistant: 'Assistant' },
  };

  const staging = (imported: readonly ImportedActor[], services: readonly Service[] = []) => ({
    ...opening,
    features: [orchard],
    services,
    importedActors: imported,
  });

  const start = async () => {
    const started = await startInstalledHost(kept, { ...opening, features: [orchard] });

    if (started.kind === 'started') {
      onTestFinished(() => started.host.stop({ graceMs: 0 }));
    }

    return started;
  };

  const startOrThrow = async () => {
    const started = await start();

    if (started.kind !== 'started') {
      throw new Error(`the host did not start: ${JSON.stringify(started)}`);
    }

    return started.host;
  };

  const stageOrThrow = async (imported: readonly ImportedActor[]) => {
    const staged = await stageImport(kept, staging(imported));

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

    return capabilityAllExcept(host, { features: [orchard] }, owner, []).actByName(
      operation,
      input,
    );
  };

  return {
    calls,
    closes,
    start,
    startOrThrow,
    stageOrThrow,
    actAsOwner,
    stage: (imported: readonly ImportedActor[]) => stageImport(kept, staging(imported)),
    stageWithPantry: (imported: readonly ImportedActor[]) =>
      stageImport(kept, staging(imported, [pantry.service])),
    create: () =>
      createInstallation(kept, {
        ...opening,
        build: () => ({ plan: buildTestPlan({ features: [orchard] }), imports: [] }),
      }),

    // The pantry service's shelves, which a read refuses while the table is missing.
    readShelves: () =>
      store.withReadTransaction((tx) =>
        buildOwner<{ pantry_shelves: { shelf_id: string } }>('pantry', [])
          .toTables(tx)
          .selectFrom('pantry_shelves')
          .select('shelf_id')
          .execute(),
      ),
    stageKilledAfterStaging: (imported: readonly ImportedActor[]) =>
      stageImportAt(kept, staging(imported), {
        afterStaging: () => Promise.reject(new Error('the import process was killed')),
      }),
    activate: () =>
      activateImport(
        { store, clock, actors: roles },
        { sourceFingerprint: 'source-41', manifest: {} },
      ),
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

test('#start refuses a staged store on every start, and closes it each time', async () => {
  const ctx = await setupTest();

  await ctx.stageOrThrow([{ role: 'owner', id: 'actor-owner-5c1e', label: 'Owner' }]);

  const first = await ctx.start();
  const again = await ctx.start();

  const refusal = {
    kind: 'refused',
    reason: 'staged',
    detail:
      'an install or import staged this store and never finished; move the file aside, then run the install or import again',
  } as const;

  expect({ first, again, closes: ctx.closes }).toStrictEqual({
    first: refusal,
    again: refusal,
    closes: ['closed', 'closed'],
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

  await ctx.create();

  const staged = await ctx.stage([]);

  expect(staged).toStrictEqual({
    kind: 'refused',
    reason: 'already-installed',
    detail: expect.stringMatching(/^installation \S+ exists$/u),
  });
});

test('#stageImport killed once the kernel staged the store leaves a store that every start refuses', async () => {
  const ctx = await setupTest();

  await ctx.stageKilledAfterStaging([]).catch(() => null);

  const started = await ctx.start();

  expect(started).toStrictEqual({
    kind: 'refused',
    reason: 'staged',
    detail:
      'an install or import staged this store and never finished; move the file aside, then run the install or import again',
  });
});

test('#write refuses once the import is activated', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);

  await ctx.activate();

  await expect(staged.write(() => Promise.resolve(null))).rejects.toThrowWithMessage(
    Error,
    'the import is no longer staged; start the installation instead',
  );
});

test('#start after activation sweeps a started send the import left', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);

  await ctx.seed.startedSend(staged, 'send-seeded-1');
  await ctx.activate();

  const host = await ctx.startOrThrow();

  await host.stop({ graceMs: 0 });

  const state = await ctx.readSendState('send-seeded-1');

  expect(state).toBe('unknown');
});

test('#start after activation keeps the projection rows that the import folded on the staged store', async () => {
  const ctx = await setupTest();

  const staged = await ctx.stageOrThrow([
    { role: 'owner', id: 'actor-owner-5c1e', label: 'Owner' },
  ]);

  await ctx.importTree(staged, 'tree-imported-1', 'medlar');
  await ctx.activate();

  const host = await ctx.startOrThrow();

  await ctx.actAsOwner(host, 'orchard.plant', { name: 'quince' });

  const names = await ctx.readTreeNames();

  expect(names).toStrictEqual(['medlar', 'quince']);
});
