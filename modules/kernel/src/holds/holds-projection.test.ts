import { expect, test } from 'bun:test';
import {
  EVENTS_OWNER,
  buildOwnedProjections,
  openEventLog,
  openLocalKeyRing,
} from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { KERNEL_MIGRATIONS } from '../schema/kernel-migrations.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { createProjectionStore } from '../test-utils/create-projection-store.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { HOLDS_PROJECTION } from './holds-projection.ts';

async function setupTest() {
  const job = { type: 'pump.job', id: 'job-1' };
  const ids = createTestIDs();

  const projection = await createProjectionStore({
    owner: KERNEL_OWNER,
    projection: HOLDS_PROJECTION,
    readRows: (db) => db.selectFrom('kernel_past_holds').selectAll().orderBy('until_ms').execute(),
  });

  const buildEvent = (kind: 'kernel.held' | 'kernel.released', reason = 'pump.limit') => ({
    kind,
    subject: { type: 'kernel.hold', id: ids.uuid() },
    clear: { subject: job, reason },
  });

  // A store as it was before past holds had a table, whose holds were projected without them.
  const openOlderStore = async () => {
    const added = KERNEL_MIGRATIONS.findIndex((migration) => migration.name === 'add-past-holds');

    const store = await createTestStore([
      EVENTS_OWNER,
      { name: 'kernel', migrations: KERNEL_MIGRATIONS.slice(0, added) },
    ]);

    const keyRing = openLocalKeyRing(ids.bytes(32));

    const openLog = (holds: typeof HOLDS_PROJECTION) =>
      openEventLog({
        keyRing,
        ids,
        projections: [buildOwnedProjections(KERNEL_OWNER, [holds])],
        inMemory: [],
      });

    const older = openLog({
      ...HOLDS_PROJECTION,
      version: '1',
      reset: () => Promise.resolve(),
      apply: () => Promise.resolve(),
    });

    await store.withWriteTransaction(async (tx) => {
      await older.bindKeyRing(tx);
      await older.syncProjections(tx);
    });

    return {
      append: (event: ReturnType<typeof buildEvent>, atMs: number) =>
        store.withWriteTransaction((tx) =>
          older.append(tx, {
            ...event,
            payload: {},
            eventID: ids.uuid(),
            atMs,
            actorID: 'actor-owner',
          }),
        ),
      upgrade: async () => {
        await store.runMigrations([EVENTS_OWNER, KERNEL_OWNER], 0);
        await store.withWriteTransaction((tx) => openLog(HOLDS_PROJECTION).syncProjections(tx));
      },
      readPastRows: () =>
        store.withReadTransaction((tx) =>
          KERNEL_OWNER.toTables(tx).selectFrom('kernel_past_holds').selectAll().execute(),
        ),
    };
  };

  return { ...projection, buildEvent, openOlderStore };
}

test('it builds the same past holds live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.append(ctx.buildEvent('kernel.held'), 1000);

  const first = await ctx.append(ctx.buildEvent('kernel.released'), 2000);

  await ctx.append(ctx.buildEvent('kernel.held'), 3000);

  const second = await ctx.append(ctx.buildEvent('kernel.released'), 5000);
  const rows = await ctx.readLiveAndRebuilt();

  const expected = [
    {
      event_id: first.eventID,
      subject_type: 'pump.job',
      subject_id: 'job-1',
      since_ms: 1000,
      until_ms: 2000,
    },
    {
      event_id: second.eventID,
      subject_type: 'pump.job',
      subject_id: 'job-1',
      since_ms: 3000,
      until_ms: 5000,
    },
  ];

  expect(rows).toStrictEqual({ live: expected, rebuilt: expected });
});

test('it ends only the hold that was lifted when its subject has two', async () => {
  const ctx = await setupTest();

  await ctx.append(ctx.buildEvent('kernel.held', 'pump.limit'), 1000);
  await ctx.append(ctx.buildEvent('kernel.held', 'pump.rest'), 1500);

  const released = await ctx.append(ctx.buildEvent('kernel.released', 'pump.rest'), 2000);
  const rows = await ctx.readLiveAndRebuilt();

  const expected = [
    {
      event_id: released.eventID,
      subject_type: 'pump.job',
      subject_id: 'job-1',
      since_ms: 1500,
      until_ms: 2000,
    },
  ];

  expect(rows).toStrictEqual({ live: expected, rebuilt: expected });
});

test('it fills the past holds of an older store from its events when the store opens', async () => {
  const ctx = await setupTest();
  const older = await ctx.openOlderStore();

  await older.append(ctx.buildEvent('kernel.held'), 1000);

  const released = await older.append(ctx.buildEvent('kernel.released'), 2000);

  await older.upgrade();

  const rows = await older.readPastRows();

  expect(rows).toStrictEqual([
    {
      event_id: released.eventID,
      subject_type: 'pump.job',
      subject_id: 'job-1',
      since_ms: 1000,
      until_ms: 2000,
    },
  ]);
});
