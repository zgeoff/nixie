import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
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

  const append = (kind: string, payload: JsonObject, atMs: number) =>
    projection.append({ kind, subject: { type: 'reminders.reminder', id: 'r-1' }, payload }, atMs);

  return { ...projection, append };
}

test('it builds the same row of an edited reminder that came, live and after a rebuild', async () => {
  const ctx = await setupTest();

  const set = await ctx.append(
    'reminders.set',
    { name: 'Ferns', note: 'Water the ferns', when: { at: 1_800_000_060_000 } },
    1_800_000_000_000,
  );

  const edited = await ctx.append(
    'reminders.edited',
    { name: 'Ferns', note: 'Water them well', when: { at: 1_800_000_120_000 } },
    1_800_000_030_000,
  );

  await ctx.append('reminders.delivered', {}, 1_800_000_120_000);

  const row = {
    reminder_id: 'r-1',
    content_event_id: edited.eventID,
    thread_id: null,
    held_reason: null,
    repeats: 0 as const,
    state: 'delivered' as const,
    created_at_ms: 1_800_000_000_000,
    set_seq: set.seq,
    delivered_at_ms: 1_800_000_120_000,
    recent_ms: '[1800000120000]',
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});

test('it keeps a repeat scheduled each time it comes, live and after a rebuild', async () => {
  const ctx = await setupTest();

  const set = await ctx.append(
    'reminders.set',
    {
      name: 'Stretch',
      note: 'Stand up',
      when: { schedule: { repeat: { frequency: 'hourly' }, zone: 'owner', catchUp: 'once' } },
    },
    1_800_000_000_000,
  );

  await ctx.append('reminders.delivered', {}, 1);
  await ctx.append('reminders.delivered', {}, 2);
  await ctx.append('reminders.delivered', {}, 3);
  await ctx.append('reminders.delivered', {}, 4);

  const row = {
    reminder_id: 'r-1',
    content_event_id: set.eventID,
    thread_id: null,
    held_reason: null,
    repeats: 1 as const,
    state: 'scheduled' as const,
    created_at_ms: 1_800_000_000_000,
    set_seq: set.seq,
    delivered_at_ms: null,
    recent_ms: '[2,3,4]',
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});

test('it keeps a forgotten reminder gone, live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.append(
    'reminders.set',
    { name: 'Ferns', note: 'Water the ferns', when: { at: 1_800_000_060_000 } },
    1_800_000_000_000,
  );

  await ctx.append(
    'reminders.edited',
    { name: 'Ferns', note: 'Water them well', when: { at: 1_800_000_060_000 } },
    1_800_000_030_000,
  );

  await ctx.append('reminders.delivered', {}, 1_800_000_060_000);
  await ctx.erase({ subject: { type: 'reminders.reminder', id: 'r-1' } });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [], rebuilt: [] });
});

test('it keeps the thread and held reason from older events across an edit and a rebuild', async () => {
  const ctx = await setupTest();

  const set = await ctx.append(
    'reminders.set',
    {
      name: 'Cold room',
      note: 'Read both thermometers.',
      when: { at: 1_800_000_060_000 },
      destination: { threadID: 'packing-room', agentID: 'robin' },
    },
    1_800_000_000_000,
  );

  const edited = await ctx.append(
    'reminders.edited',
    { name: 'Cold room', note: 'Read the wall thermometer.', when: { at: 1_800_000_060_000 } },
    1_800_000_030_000,
  );

  await ctx.append('reminders.held', { reason: 'The thread is unavailable.' }, 1_800_000_060_000);

  const row = {
    reminder_id: 'r-1',
    content_event_id: edited.eventID,
    thread_id: 'packing-room',
    held_reason: 'The thread is unavailable.',
    repeats: 0 as const,
    state: 'scheduled' as const,
    created_at_ms: 1_800_000_000_000,
    set_seq: set.seq,
    delivered_at_ms: null,
    recent_ms: '[]',
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});
