import type { ReminderRow, ReminderView } from '../types.ts';

export function toReminderView(row: ReminderRow): ReminderView {
  return {
    reminderID: row.reminder_id,
    occurrenceID: row.occurrence_id,
    ownerID: row.owner_id,
    text: row.text,
    dueAtMs: row.due_at_ms,
    state: row.state,
    attempts: row.attempts,
    lastReason: row.last_reason,
    receipt: row.receipt,
    createdAtMs: row.created_at_ms,
    settledAtMs: row.settled_at_ms,
  };
}
