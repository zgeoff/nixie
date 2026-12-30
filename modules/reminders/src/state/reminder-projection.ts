import type { Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { REMINDER_EVENT_KINDS, SHOWN_TIMES } from '../constants.ts';
import type { ReminderContent, RemindersTables } from '../types.ts';
import { parseRecentTimes } from './parse-recent-times.ts';
import { parseReminderEvent } from './parse-reminder-event.ts';

// Reads only the event and reminders_items, never the clock, so a rebuild gives the same rows.
// An event for a reminder whose reminders.set was erased finds no row and changes nothing.
export const reminderProjection: Projection<RemindersTables> = {
  name: 'items',
  version: 7,
  kinds: REMINDER_EVENT_KINDS,
  reset: async (db) => {
    await db.deleteFrom('reminders_items').execute();
  },
  apply: (db, event) => applyReminderEvent(db, event),
  forget: async (db, event) => {
    await db.deleteFrom('reminders_items').where('reminder_id', '=', event.subject.id).execute();
  },
};

type ReminderDb = Transaction<RemindersTables>;

type ProjectedEvent = Parameters<Projection<RemindersTables>['apply']>[1];

async function applyReminderEvent(db: ReminderDb, event: ProjectedEvent): Promise<void> {
  const reminderID = event.subject.id;

  await match(parseReminderEvent(event.kind, event.data))
    .with({ kind: 'reminders.destination-imported' }, async (added) => {
      await db
        .updateTable('reminders_items')
        .set({ thread_id: added.payload.threadID })
        .where('reminder_id', '=', reminderID)
        .where('thread_id', 'is', null)
        .execute();
    })
    .with({ kind: 'reminders.set' }, async (set) => {
      await db
        .insertInto('reminders_items')
        .values({
          reminder_id: reminderID,
          content_event_id: event.eventID,
          thread_id: set.payload.destination?.threadID ?? null,
          held_reason: null,
          repeats: toRepeats(set.payload),
          state: 'scheduled',
          created_at_ms: event.atMs,
          set_seq: event.seq,
          delivered_at_ms: null,
          recent_ms: '[]',
        })
        .execute();
    })
    .with({ kind: 'reminders.edited' }, async (edited) => {
      await db
        .updateTable('reminders_items')
        .set({ content_event_id: event.eventID, repeats: toRepeats(edited.payload) })
        .where('reminder_id', '=', reminderID)
        .execute();
    })
    .with({ kind: 'reminders.delivered' }, () => applyDelivered(db, event))
    .with({ kind: 'reminders.held' }, async (held) => {
      await db
        .updateTable('reminders_items')
        .set({ held_reason: held.payload.reason })
        .where('reminder_id', '=', reminderID)
        .execute();
    })
    .with({ kind: 'reminders.cancelled' }, async () => {
      await db
        .updateTable('reminders_items')
        .set({ state: 'cancelled' })
        .where('reminder_id', '=', reminderID)
        .execute();
    })
    .exhaustive();
}

function toRepeats(content: ReminderContent): 0 | 1 {
  return 'schedule' in content.when ? 1 : 0;
}

async function applyDelivered(db: ReminderDb, event: ProjectedEvent): Promise<void> {
  const row = await db
    .selectFrom('reminders_items')
    .select(['repeats', 'recent_ms'])
    .where('reminder_id', '=', event.subject.id)
    .executeTakeFirst();

  if (row === undefined) {
    return;
  }

  const recentMs = [...parseRecentTimes(row.recent_ms), event.atMs].slice(-SHOWN_TIMES);

  await db
    .updateTable('reminders_items')
    .set({
      recent_ms: JSON.stringify(recentMs),
      ...(row.repeats === 0 ? { state: 'delivered', delivered_at_ms: event.atMs } : {}),
    })
    .where('reminder_id', '=', event.subject.id)
    .execute();
}
