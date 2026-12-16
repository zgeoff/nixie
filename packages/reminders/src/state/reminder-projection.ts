import type { EventEnvelope, ProjectedEvent, Projection, Sql } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { REMINDER_EVENT_KINDS, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { collectCopiedFrom } from './collect-copied-from.ts';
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
    sql.run('DELETE FROM reminders_sources');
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
  const seq = event.seq;
  const open = "state IN ('scheduled', 'waiting', 'failing')";

  match(parsed.input)
    .with({ kind: 'reminders.set' }, (reminderEvent) => {
      const payload = reminderEvent.payload;

      invariant(payload.reminderID === reminderID, 'reminders.set subject must be its reminder');

      sql.run(
        `INSERT INTO reminders_items
          (reminder_id, occurrence_id, owner_id, set_event_id, due_at_ms, state, attempts, created_at_ms)
          VALUES (?, ?, ?, ?, ?, 'scheduled', 0, ?)`,
        payload.reminderID,
        payload.occurrenceID,
        payload.ownerID,
        event.eventID,
        payload.dueAtMs,
        atMs,
      );

      for (const sourceEventID of collectCopiedFrom(event)) {
        sql.run(
          'INSERT OR IGNORE INTO reminders_sources (reminder_id, source_event_id) VALUES (?, ?)',
          reminderID,
          sourceEventID,
        );
      }
    })
    .with({ kind: 'reminders.rescheduled' }, (reminderEvent) => {
      const payload = reminderEvent.payload;

      sql.run(
        `UPDATE reminders_items SET due_at_ms = ?, state = 'scheduled', attempts = 0, last_reason_event_id = NULL,
          last_reason_seq = ? WHERE reminder_id = ? AND occurrence_id = ? AND ${open}`,
        payload.dueAtMs,
        seq,
        reminderID,
        payload.occurrenceID,
      );
    })
    .with({ kind: 'reminders.waiting' }, { kind: 'reminders.delivery-failed' }, (outcome) => {
      const state = outcome.kind === 'reminders.waiting' ? 'waiting' : 'failing';
      const payload = outcome.payload;

      sql.run(
        `UPDATE reminders_items SET state = ?, attempts = ?, last_reason_event_id = ?, last_reason_seq = ?
          WHERE reminder_id = ? AND occurrence_id = ? AND ${open}`,
        state,
        payload.attempt,
        event.eventID,
        seq,
        reminderID,
        payload.occurrenceID,
      );
    })
    .with({ kind: 'reminders.delivered' }, (reminderEvent) => {
      const payload = reminderEvent.payload;

      sql.run(
        `UPDATE reminders_items SET state = 'delivered', attempts = ?, last_reason_event_id = NULL, last_reason_seq = ?,
          receipt_event_id = ?, receipt_seq = ?, settled_at_ms = ? WHERE reminder_id = ? AND occurrence_id = ? AND ${open}`,
        payload.attempt,
        seq,
        event.eventID,
        seq,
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

// Reminder events are erased as a whole subject. Erasing one waiting or failed event by ID gives other
// attempt counts live and after a rebuild, so a feature that does that must first put attempts in open.
function forgetReminderEvent(sql: Sql, event: EventEnvelope): void {
  if (event.subject.type !== REMINDER_SUBJECT_TYPE) {
    return;
  }

  if (event.kind === 'reminders.set') {
    sql.run('DELETE FROM reminders_items WHERE reminder_id = ?', event.subject.id);
    sql.run('DELETE FROM reminders_sources WHERE reminder_id = ?', event.subject.id);

    return;
  }

  // A rebuild forgets each erased event at its place in seq order, so blank a value only when this
  // event or an older one wrote it, and the live rows match the rebuilt ones.
  sql.run(
    `UPDATE reminders_items SET last_reason_event_id = NULL, last_reason_seq = ?
      WHERE reminder_id = ? AND (last_reason_seq IS NULL OR last_reason_seq <= ?)`,
    event.seq,
    event.subject.id,
    event.seq,
  );

  sql.run(
    `UPDATE reminders_items SET receipt_event_id = NULL, receipt_seq = ?
      WHERE reminder_id = ? AND (receipt_seq IS NULL OR receipt_seq <= ?)`,
    event.seq,
    event.subject.id,
    event.seq,
  );
}
