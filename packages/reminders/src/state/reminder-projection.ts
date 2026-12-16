import type { EventEnvelope, ProjectedEvent, Projection, Sql } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { REMINDER_EVENT_KINDS, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { parseReminderEvent } from './parse-reminder-event.ts';

// Reads only the event and reminders_items, never the clock, so a rebuild gives the same rows.
// An event for a reminder whose reminders.set was erased finds no row and changes nothing.
export const reminderProjection: Projection = {
  owner: 'reminders',
  name: 'items',
  version: '1',
  kinds: REMINDER_EVENT_KINDS,
  reset(sql) {
    sql.run('DELETE FROM reminders_items');
  },
  apply(sql, event) {
    applyReminderEvent(sql, event);
  },
  forget(sql, event) {
    forgetReminderEvent(sql, event);
  },
};

function applyReminderEvent(sql: Sql, event: ProjectedEvent): void {
  const parsed = parseReminderEvent(event.kind, event.data);

  invariant(parsed.kind === 'valid', () => `reminders projection got a bad event ${event.eventID}`);

  const reminderID = event.subject.id;
  const atMs = event.atMs;
  const open = "state IN ('scheduled', 'waiting', 'failing')";

  match(parsed.input)
    .with({ kind: 'reminders.set' }, (reminderEvent) => {
      const payload = reminderEvent.payload;

      invariant(payload.reminderID === reminderID, 'reminders.set subject must be its reminder');

      sql.run(
        `INSERT INTO reminders_items
          (reminder_id, occurrence_id, owner_id, text, due_at_ms, state, attempts, created_at_ms)
          VALUES (?, ?, ?, ?, ?, 'scheduled', 0, ?)`,
        payload.reminderID,
        payload.occurrenceID,
        payload.ownerID,
        payload.text,
        payload.dueAtMs,
        atMs,
      );
    })
    .with({ kind: 'reminders.rescheduled' }, (reminderEvent) => {
      const payload = reminderEvent.payload;

      sql.run(
        `UPDATE reminders_items SET due_at_ms = ?, state = 'scheduled', attempts = 0, last_reason = NULL
          WHERE reminder_id = ? AND occurrence_id = ? AND ${open}`,
        payload.dueAtMs,
        reminderID,
        payload.occurrenceID,
      );
    })
    .with({ kind: 'reminders.waiting' }, { kind: 'reminders.delivery-failed' }, (outcome) => {
      const state = outcome.kind === 'reminders.waiting' ? 'waiting' : 'failing';
      const payload = outcome.payload;

      sql.run(
        `UPDATE reminders_items SET state = ?, attempts = ?, last_reason = ?
          WHERE reminder_id = ? AND occurrence_id = ? AND ${open}`,
        state,
        payload.attempt,
        payload.reason,
        reminderID,
        payload.occurrenceID,
      );
    })
    .with({ kind: 'reminders.delivered' }, (reminderEvent) => {
      const payload = reminderEvent.payload;

      sql.run(
        `UPDATE reminders_items SET state = 'delivered', attempts = ?, last_reason = NULL, receipt = ?, settled_at_ms = ?
          WHERE reminder_id = ? AND occurrence_id = ? AND ${open}`,
        payload.attempt,
        payload.receipt,
        atMs,
        reminderID,
        payload.occurrenceID,
      );
    })
    .with({ kind: 'reminders.cancelled' }, (reminderEvent) => {
      const payload = reminderEvent.payload;

      sql.run(
        `UPDATE reminders_items SET state = 'cancelled', settled_at_ms = ?
          WHERE reminder_id = ? AND occurrence_id = ? AND ${open}`,
        atMs,
        reminderID,
        payload.occurrenceID,
      );
    })
    .exhaustive();
}

// Erasing reminders.set removes the reminder, text included. Erasing any later event blanks the
// free text it carried, the reason and the receipt, and keeps the reminder's state.
function forgetReminderEvent(sql: Sql, event: EventEnvelope): void {
  if (event.subject.type !== REMINDER_SUBJECT_TYPE) {
    return;
  }

  if (event.kind === 'reminders.set') {
    sql.run('DELETE FROM reminders_items WHERE reminder_id = ?', event.subject.id);

    return;
  }

  sql.run(
    'UPDATE reminders_items SET last_reason = NULL, receipt = NULL WHERE reminder_id = ?',
    event.subject.id,
  );
}
