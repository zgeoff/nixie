import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { REMINDER_EVENT_KINDS, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import type { RemindersTables } from '../types.ts';
import { parseReminderEvent } from './parse-reminder-event.ts';

// Reads only the event and reminders_items, never the clock, so a rebuild gives the same rows.
// An event for a reminder whose reminders.set was erased finds no row and changes nothing.
export const reminderProjection: Projection<RemindersTables> = {
  name: 'items',
  version: '3',
  kinds: REMINDER_EVENT_KINDS,
  reset: async (db) => {
    await db.deleteFrom('reminders_items').execute();
  },
  apply: (db, event) => applyReminderEvent(db, event),
  forget: (db, event) => forgetReminderEvent(db, event),
};

type ReminderDb = Transaction<RemindersTables>;

type ProjectedEvent = Parameters<Projection<RemindersTables>['apply']>[1];

async function applyReminderEvent(db: ReminderDb, event: ProjectedEvent): Promise<void> {
  const parsed = parseReminderEvent(event.kind, event.data);

  invariant(parsed.kind === 'valid', () => `reminders projection got a bad event ${event.eventID}`);

  const reminderID = event.subject.id;
  const seq = event.seq;

  const updateOpen = (occurrenceID: string) =>
    db
      .updateTable('reminders_items')
      .where('reminder_id', '=', reminderID)
      .where('occurrence_id', '=', occurrenceID)
      .where('state', '=', 'scheduled');

  await match(parsed.input)
    .with({ kind: 'reminders.set' }, async (reminderEvent) => {
      const payload = reminderEvent.payload;

      invariant(payload.reminderID === reminderID, 'reminders.set subject must be its reminder');

      await db
        .insertInto('reminders_items')
        .values({
          reminder_id: payload.reminderID,
          occurrence_id: payload.occurrenceID,
          owner_id: payload.ownerID,
          set_event_id: event.eventID,
          due_at_ms: payload.dueAtMs,
          state: 'scheduled',
          receipt_event_id: null,
          receipt_seq: null,
          created_at_ms: event.atMs,
          settled_at_ms: null,
        })
        .execute();
    })
    .with({ kind: 'reminders.rescheduled' }, async (reminderEvent) => {
      await updateOpen(reminderEvent.payload.occurrenceID)
        .set({ due_at_ms: reminderEvent.payload.dueAtMs })
        .execute();
    })
    .with({ kind: 'reminders.delivered' }, async (reminderEvent) => {
      await updateOpen(reminderEvent.payload.occurrenceID)
        .set({
          state: 'delivered',
          receipt_event_id: event.eventID,
          receipt_seq: seq,
          settled_at_ms: event.atMs,
        })
        .execute();
    })
    .with({ kind: 'reminders.cancelled' }, async (reminderEvent) => {
      await updateOpen(reminderEvent.payload.occurrenceID)
        .set({ state: 'cancelled', settled_at_ms: event.atMs })
        .execute();
    })
    .exhaustive();
}

async function forgetReminderEvent(db: ReminderDb, event: EventEnvelope): Promise<void> {
  if (event.subject.type !== REMINDER_SUBJECT_TYPE) {
    return;
  }

  if (event.kind === 'reminders.set') {
    await db.deleteFrom('reminders_items').where('reminder_id', '=', event.subject.id).execute();

    return;
  }

  // A rebuild forgets each erased event at its place in seq order, so blank a value only when this
  // event or an older one wrote it, and the live rows match the rebuilt ones.
  await db
    .updateTable('reminders_items')
    .set({ receipt_event_id: null, receipt_seq: event.seq })
    .where('reminder_id', '=', event.subject.id)
    .where((eb) => eb.or([eb('receipt_seq', 'is', null), eb('receipt_seq', '<=', event.seq)]))
    .execute();
}
