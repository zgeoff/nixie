import { expect, test } from 'bun:test';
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

  return { ...projection, buildEvent };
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
      copy_id: null,
      taken_at_ms: null,
    },
    {
      event_id: second.eventID,
      subject_type: 'pump.job',
      subject_id: 'job-1',
      since_ms: 3000,
      until_ms: 5000,
      copy_id: null,
      taken_at_ms: null,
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
      copy_id: null,
      taken_at_ms: null,
    },
  ];

  expect(rows).toStrictEqual({ live: expected, rebuilt: expected });
});

test('it keeps the copy that a store was restored from with the hold that the user lifted', async () => {
  const ctx = await setupTest();

  const everything = { type: 'kernel.everything', id: 'everything' };
  const subject = { type: 'kernel.hold', id: 'copy-1' };
  const hold = { subject: everything, reason: 'kernel.restored' };

  await ctx.append(
    { kind: 'kernel.restored', subject, clear: { copyID: 'copy-1', takenAtMs: 500 } },
    1000,
  );

  await ctx.append({ kind: 'kernel.held', subject, clear: hold }, 1000);

  const released = await ctx.append({ kind: 'kernel.released', subject, clear: hold }, 2000);
  const rows = await ctx.readLiveAndRebuilt();

  const expected = [
    {
      event_id: released.eventID,
      subject_type: 'kernel.everything',
      subject_id: 'everything',
      since_ms: 1000,
      until_ms: 2000,
      copy_id: 'copy-1',
      taken_at_ms: 500,
    },
  ];

  expect(rows).toStrictEqual({ live: expected, rebuilt: expected });
});
