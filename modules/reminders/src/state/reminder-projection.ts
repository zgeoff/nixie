import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { OPEN_STATES, REMINDER_EVENT_KINDS, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import type { RemindersTables } from '../types.ts';
import { parseReminderEvent } from './parse-reminder-event.ts';

// Reads only the event and reminders_items, never the clock, so a rebuild gives the same rows.
// An event for a reminder whose reminders.set was erased finds no row and changes nothing.
export const reminderProjection: Projection<RemindersTables> = {
  name: 'items',
  version: '2',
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
      .where('state', 'in', OPEN_STATES);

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
          attempts: 0,
          last_reason_event_id: null,
          last_reason_seq: null,
          receipt_event_id: null,
          receipt_seq: null,
          created_at_ms: event.atMs,
          settled_at_ms: null,
        })
        .execute();
    })
    .with({ kind: 'reminders.rescheduled' }, async (reminderEvent) => {
      await updateOpen(reminderEvent.payload.occurrenceID)
        .set({
          due_at_ms: reminderEvent.payload.dueAtMs,
          state: 'scheduled',
          attempts: 0,
          last_reason_event_id: null,
          last_reason_seq: seq,
        })
        .execute();
    })
    .with({ kind: 'reminders.waiting' }, { kind: 'reminders.delivery-failed' }, async (outcome) => {
      await updateOpen(outcome.payload.occurrenceID)
        .set({
          state: outcome.kind === 'reminders.waiting' ? 'waiting' : 'failing',
          attempts: outcome.payload.attempt,
          last_reason_event_id: event.eventID,
          last_reason_seq: seq,
        })
        .execute();
    })
    .with({ kind: 'reminders.delivered' }, async (reminderEvent) => {
      await updateOpen(reminderEvent.payload.occurrenceID)
        .set({
          state: 'delivered',
          attempts: reminderEvent.payload.attempt,
          last_reason_event_id: null,
          last_reason_seq: seq,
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

// Reminder events are erased as a whole subject. Erasing one waiting or failed event by ID gives other
// attempt counts live and after a rebuild, so a feature that does that must first put attempts in open.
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
    .set({ last_reason_event_id: null, last_reason_seq: event.seq })
    .where('reminder_id', '=', event.subject.id)
    .where((eb) =>
      eb.or([eb('last_reason_seq', 'is', null), eb('last_reason_seq', '<=', event.seq)]),
    )
    .execute();

  await db
    .updateTable('reminders_items')
    .set({ receipt_event_id: null, receipt_seq: event.seq })
    .where('reminder_id', '=', event.subject.id)
    .where((eb) => eb.or([eb('receipt_seq', 'is', null), eb('receipt_seq', '<=', event.seq)]))
    .execute();
}
