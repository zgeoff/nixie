import { expect, onTestFinished, test } from 'bun:test';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { createInstallation } from '../installation/create-installation.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { buildTestPlan, startInstalledHost } from '../test-utils/start-installed-host.ts';
import type { Feature } from '../types.ts';
import { listOwnerSchemas } from './list-owner-schemas.ts';
import type { WorkerFailure } from './start-worker-loops.ts';

interface GardenTables {
  readonly garden_weedings: { weeding_id: string };
}

interface StartOptions {
  readonly onWorkerFailure?: (failure: WorkerFailure) => void;
}

function setupTest() {
  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed' } },
    migrations: [
      {
        name: 'create-weedings',
        up: (db) =>
          db.schema
            .createTable('garden_weedings')
            .addColumn('weeding_id', 'text', (column) => column.primaryKey())
            .execute(),
      },
    ],
  });

  const weedings = kit.projection({
    name: 'weedings',
    version: '1',
    kinds: ['garden.weeded'],
    reset: async (db) => {
      await db.deleteFrom('garden_weedings').execute();
    },
    apply: async (db, event) => {
      await db.insertInto('garden_weedings').values({ weeding_id: event.eventID }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('garden_weedings').where('weeding_id', '=', event.eventID).execute();
    },
  });

  const count = kit.operation({
    description: 'Counts the weedings.',
    input: z.object({}),
    output: z.number(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Count the weedings.', fields: [] }),
    apply: async (tx) => {
      const rows = await tx.db.selectFrom('garden_weedings').selectAll().execute();

      return done(rows.length);
    },
  });

  type Work = Parameters<typeof kit.worker>[0]['work'];

  const clock = manualClock(0);
  const steps: string[] = [];
  const failures: WorkerFailure[] = [];

  const start = async (doWork: Work, options: StartOptions = {}) => {
    const weeder = kit.worker({ name: 'weeder', everyMs: 60_000, work: doWork });

    const garden = kit.feature({
      operations: { 'garden.count': count },
      projections: [weedings],
      workers: [weeder],
    });

    const features: readonly Feature[] = [garden];

    const store = await createTestStore(listOwnerSchemas(features));

    const plan = buildTestPlan({
      features,
      scrubText: (text) => text.replaceAll('turnip-7', '[cut]'),
    });

    const opening = {
      keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
      clock,
      ids: createTestIDs(),
      roles: { owner: 'Owner' },
    };

    await createInstallation(
      { ...store, close: () => Promise.resolve() },
      {
        ...opening,
        build: () => plan,
        imports: [],
        importedActors: [{ role: 'owner', id: 'owner', label: 'Owner' }],
      },
    );

    const closing = {
      ...store,
      close: () => {
        steps.push('store closed');

        return Promise.resolve();
      },
    };

    const started = await startInstalledHost(closing, {
      ...opening,
      ...plan,
      onWorkerFailure:
        options.onWorkerFailure ??
        ((failure) => {
          failures.push(failure);
        }),
    });

    if (started.kind !== 'started') {
      throw new Error(`the host did not start: ${JSON.stringify(started)}`);
    }

    onTestFinished(() => started.host.stop({ graceMs: 0 }));

    return {
      host: started.host,
      readWeedingActors: () =>
        store.withReadTransaction(async (tx) => {
          const log = openEventLog({
            keyRing: opening.keyRing,
            ids: createTestIDs(),
            projections: [],
            inMemory: [],
          });

          const events = await log.read(tx, {});

          return events
            .filter((event) => event.kind === 'garden.weeded')
            .map((event) => event.actorID);
        }),
      readWorkerEvents: () =>
        store.withReadTransaction(async (tx) => {
          const log = openEventLog({
            keyRing: opening.keyRing,
            ids: createTestIDs(),
            projections: [],
            inMemory: [],
          });

          const all = await log.read(tx, {});

          const events = all.filter((event) => event.subject.type === 'kernel.worker');

          return Promise.all(
            events.map(async (event) => ({
              subject: event.subject,
              kind: event.kind,
              clear: event.clear,
              payload: await log.readPayload(tx, event.eventID),
            })),
          );
        }),
      readStatus: () =>
        started.host
          .capability({ id: 'owner', label: 'Owner' }, ['kernel.status'])
          .act('kernel.status', {}),
      readWeedingCount: () =>
        started.host
          .capability({ id: 'owner', label: 'Owner' }, ['garden.count'])
          .act('garden.count', {}),
    };
  };

  return { clock, steps, failures, start };
}

test('#start starts one round of each worker at start', async () => {
  const ctx = setupTest();
  const ran = Promise.withResolvers<undefined>();
  const atMs: number[] = [];

  await ctx.start(async (context) => {
    await context.write((tx) =>
      tx.append({ kind: 'garden.weeded', subject: tx.newSubject('garden.bed'), payload: {} }),
    );

    atMs.push(context.atMs);
    ran.resolve(undefined);
  });

  await ran.promise;

  expect(atMs).toStrictEqual([0]);
});

test("#start starts a worker's next round once the clock passes its interval", async () => {
  const ctx = setupTest();
  const rounds = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const atMs: number[] = [];

  await ctx.start((context) => {
    atMs.push(context.atMs);
    rounds[atMs.length - 1]?.resolve(undefined);

    return Promise.resolve();
  });

  await rounds[0]?.promise;

  ctx.clock.advance(60_000);

  await rounds[1]?.promise;

  expect(atMs).toStrictEqual([0, 60_000]);
});

test("#start reports a worker's failing round and runs the worker again at its next interval", async () => {
  const ctx = setupTest();

  await ctx.start(() => Promise.reject(new Error('the hoe broke')));

  await waitFor(() => {
    expect(ctx.failures).toHaveLength(1);
  });

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.failures).toHaveLength(2);
  });

  expect(ctx.failures).toStrictEqual([
    { worker: 'garden.weeder', reason: 'the hoe broke' },
    { worker: 'garden.weeder', reason: 'the hoe broke' },
  ]);
});

test("#start logs a worker's first failure once, and once more as it starts to show, with the reason sealed and cut", async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.reject(new Error('the hoe broke on turnip-7')));

  await waitFor(() => {
    expect(ctx.failures).toHaveLength(1);
  });

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.failures).toHaveLength(2);
  });

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.failures).toHaveLength(3);
  });

  const events = await started.readWorkerEvents();

  expect(events).toStrictEqual([
    {
      subject: { type: 'kernel.worker', id: expect.stringMatching(/^[\da-f]{8}-[\da-f]{4}-/u) },
      kind: 'kernel.worker-failed',
      clear: { worker: 'garden.weeder' },
      payload: { kind: 'present', payload: { reason: 'the hoe broke on [cut]' } },
    },
    {
      subject: { type: 'kernel.worker', id: expect.stringMatching(/^[\da-f]{8}-[\da-f]{4}-/u) },
      kind: 'kernel.worker-failing',
      clear: { worker: 'garden.weeder', sinceMs: 0 },
      payload: { kind: 'present', payload: { reason: 'the hoe broke on [cut]' } },
    },
  ]);
});

test('#start lists a worker that keeps failing in the status, with its count and first time', async () => {
  const ctx = setupTest();

  ctx.clock.advance(5000);

  const started = await ctx.start(() => Promise.reject(new Error('the hoe broke on turnip-7')));

  await waitFor(() => {
    expect(ctx.failures).toHaveLength(1);
  });

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.failures).toHaveLength(2);
  });

  const status = await started.readStatus();

  expect(status).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      holds: [],
      failing: [
        { worker: 'garden.weeder', times: 2, sinceMs: 5000, reason: 'the hoe broke on [cut]' },
      ],
      leftOut: [],
    },
  });
});

test('#start takes a worker off the failing list once a round succeeds', async () => {
  const ctx = setupTest();
  const weeder = { fails: true };

  const started = await ctx.start(() =>
    weeder.fails ? Promise.reject(new Error('the hoe broke')) : Promise.resolve(),
  );

  await waitFor(() => {
    expect(ctx.failures).toHaveLength(1);
  });

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.failures).toHaveLength(2);
  });

  weeder.fails = false;

  ctx.clock.advance(60_000);

  await waitFor(async () => {
    const status = await started.readStatus();

    expect(status).toMatchObject({ value: { failing: [] } });
  });
});

test('#start runs the worker again after a failure report that throws', async () => {
  const ctx = setupTest();
  const reports: string[] = [];

  await ctx.start(() => Promise.reject(new Error('the hoe broke')), {
    onWorkerFailure: (failure) => {
      reports.push(failure.reason);
      throw new Error('the log is full');
    },
  });

  await waitFor(() => {
    expect(reports).toHaveLength(1);
  });

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(reports).toHaveLength(2);
  });

  expect(reports).toStrictEqual(['the hoe broke', 'the hoe broke']);
});

test("#start writes a worker's events as the feature's system actor", async () => {
  const ctx = setupTest();
  const ran = Promise.withResolvers<undefined>();

  const started = await ctx.start(async (context) => {
    await context.write((tx) =>
      tx.append({ kind: 'garden.weeded', subject: tx.newSubject('garden.bed'), payload: {} }),
    );

    ran.resolve(undefined);
  });

  await ran.promise;

  const actors = await started.readWeedingActors();

  expect(actors).toStrictEqual(['system/garden']);
});
