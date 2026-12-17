import type { ReadTx } from '@heynixie/kernel';
import type { ReminderRow, ReminderView, RemindersScope } from '../types.ts';
import { readEventText } from './read-event-text.ts';

// Opens the text, the last reason and the receipt for a row the caller already filtered on indexed columns. A
// damaged event fails the read, so a reminder is never shown without its text or silently dropped.
export async function readReminderView(
  tx: ReadTx<RemindersScope>,
  row: ReminderRow,
): Promise<ReminderView> {
  const text = await readEventText(tx, row.set_event_id, 'text');

  if (text.kind !== 'present') {
    throw new Error(
      `reminder ${row.reminder_id} has no readable text: ${describeUnreadable(text)}`,
    );
  }

  return {
    reminderID: row.reminder_id,
    occurrenceID: row.occurrence_id,
    ownerID: row.owner_id,
    text: text.text,
    dueAtMs: row.due_at_ms,
    state: row.state,
    attempts: row.attempts,
    lastReason: await readLastReason(tx, row),
    receipt: await readReceipt(tx, row),
    createdAtMs: row.created_at_ms,
    settledAtMs: row.settled_at_ms,
  };
}

function describeUnreadable(
  text: { readonly kind: 'erased' } | { readonly kind: 'damaged'; readonly detail: string },
): string {
  return text.kind === 'erased' ? 'its set event is erased but the row remains' : text.detail;
}

async function readLastReason(
  tx: ReadTx<RemindersScope>,
  row: ReminderRow,
): Promise<string | null> {
  if (row.last_reason_event_id === null) {
    return null;
  }

  const reason = await readEventText(tx, row.last_reason_event_id, 'reason');

  if (reason.kind === 'damaged') {
    throw new Error(`reminder ${row.reminder_id} has an unreadable reason: ${reason.detail}`);
  }

  return reason.kind === 'present' ? reason.text : null;
}

// An occurrence imported as already delivered has a delivered event with no receipt.
async function readReceipt(tx: ReadTx<RemindersScope>, row: ReminderRow): Promise<string | null> {
  if (row.receipt_event_id === null) {
    return null;
  }

  const opened = await tx.readPayload(row.receipt_event_id);

  if (opened.kind === 'erased') {
    return null;
  }

  const receipt = opened.kind === 'present' ? opened.payload['receipt'] : undefined;

  if (receipt === null || typeof receipt === 'string') {
    return receipt;
  }

  const detail = opened.kind === 'damaged' ? opened.detail : 'its delivered event has no receipt';

  throw new Error(`reminder ${row.reminder_id} has an unreadable receipt: ${detail}`);
}
