import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { REMINDER_MIGRATIONS } from '../schema/reminder-migrations.ts';
import type { RemindersTables } from '../types.ts';
import { reminderProjection } from './reminder-projection.ts';

async function setupTest() {
  const projection = await createProjectionStore({
    owner: buildOwner<RemindersTables>('reminders', REMINDER_MIGRATIONS),
    projection: reminderProjection,
    readRows: (db) => db.selectFrom('reminders_items').selectAll().execute(),
  });

  const append = (
    kind: string,
    reminderID: string,
    payload: Record<string, string | number | null>,
    atMs: number,
  ) =>
    projection.append(
      { kind, subject: { type: 'reminders.reminder', id: reminderID }, payload },
      atMs,
    );

  return { ...projection, append };
}

test('it builds the same rows live and after a rebuild', async () => {
  const ctx = await setupTest();

  const set = await ctx.append(
    'reminders.set',
    'r-1',
    {
      reminderID: 'r-1',
      occurrenceID: 'o-1',
      ownerID: 'owner',
      text: 'Water the ferns',
      dueAtMs: 1_800_000_060_000,
    },
    1_800_000_000_000,
  );

  await ctx.append(
    'reminders.waiting',
    'r-1',
    { occurrenceID: 'o-1', reason: 'the owner is in a call', attempt: 1 },
    1_800_000_060_000,
  );

  const delivered = await ctx.append(
    'reminders.delivered',
    'r-1',
    { occurrenceID: 'o-1', receipt: 'message o-1', attempt: 2 },
    1_800_000_120_000,
  );

  const row = {
    reminder_id: 'r-1',
    occurrence_id: 'o-1',
    owner_id: 'owner',
    set_event_id: set.eventID,
    due_at_ms: 1_800_000_060_000,
    state: 'delivered' as const,
    attempts: 2,
    last_reason_event_id: null,
    last_reason_seq: expect.any(Number),
    receipt_event_id: delivered.eventID,
    receipt_seq: delivered.seq,
    created_at_ms: 1_800_000_000_000,
    settled_at_ms: 1_800_000_120_000,
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});

test('it keeps a forgotten reminder gone, live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.append(
    'reminders.set',
    'r-1',
    {
      reminderID: 'r-1',
      occurrenceID: 'o-1',
      ownerID: 'owner',
      text: 'Water the ferns',
      dueAtMs: 1_800_000_060_000,
    },
    1_800_000_000_000,
  );

  await ctx.append(
    'reminders.delivered',
    'r-1',
    { occurrenceID: 'o-1', receipt: 'message o-1', attempt: 1 },
    1_800_000_060_000,
  );

  await ctx.erase({ subject: { type: 'reminders.reminder', id: 'r-1' } });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [], rebuilt: [] });
});

test('it keeps the newer wait reason, live and after a rebuild, when an older wait event is erased', async () => {
  const ctx = await setupTest();

  await ctx.append(
    'reminders.set',
    'r-1',
    {
      reminderID: 'r-1',
      occurrenceID: 'o-1',
      ownerID: 'owner',
      text: 'Water the ferns',
      dueAtMs: 1_800_000_060_000,
    },
    1_800_000_000_000,
  );

  const older = await ctx.append(
    'reminders.waiting',
    'r-1',
    { occurrenceID: 'o-1', reason: 'the owner is in a call', attempt: 1 },
    1_800_000_060_000,
  );

  const newer = await ctx.append(
    'reminders.waiting',
    'r-1',
    { occurrenceID: 'o-1', reason: 'the owner is driving', attempt: 2 },
    1_800_000_120_000,
  );

  await ctx.erase({ eventID: older.eventID });

  const rows = await ctx.readLiveAndRebuilt();

  const reasons = {
    live: rows.live.map((row) => row.last_reason_event_id),
    rebuilt: rows.rebuilt.map((row) => row.last_reason_event_id),
  };

  expect(reasons).toStrictEqual({ live: [newer.eventID], rebuilt: [newer.eventID] });
});
