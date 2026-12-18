import type { PayloadOpened, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { ReminderRow, ReminderView, RemindersScope } from '../types.ts';
import { parseEventText } from './parse-event-text.ts';

// Opens the text, the last reason and the receipt for rows the caller already filtered on indexed columns. A
// damaged event fails the read, so a reminder is never shown without its text or silently dropped.
export async function readReminderViews(
  tx: ReadTx<RemindersScope>,
  rows: readonly ReminderRow[],
): Promise<ReminderView[]> {
  const eventIDs = rows.flatMap((row) =>
    [row.set_event_id, row.last_reason_event_id, row.receipt_event_id].filter((id) => id !== null),
  );

  const payloads = await tx.readPayloads(eventIDs);

  return rows.map((row) => buildReminderView(row, payloads));
}

type Payloads = ReadonlyMap<string, PayloadOpened>;

function buildReminderView(row: ReminderRow, payloads: Payloads): ReminderView {
  const text = parseEventText(getOpened(payloads, row.set_event_id), row.set_event_id, 'text');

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
    lastReason: findLastReason(row, payloads),
    receipt: findReceipt(row, payloads),
    createdAtMs: row.created_at_ms,
    settledAtMs: row.settled_at_ms,
  };
}

function getOpened(payloads: Payloads, eventID: string): PayloadOpened {
  const opened = payloads.get(eventID);

  invariant(opened !== undefined, 'a batch holds an entry for each ID it was given');

  return opened;
}

function describeUnreadable(
  text: { readonly kind: 'erased' } | { readonly kind: 'damaged'; readonly detail: string },
): string {
  return text.kind === 'erased' ? 'its set event is erased but the row remains' : text.detail;
}

function findLastReason(row: ReminderRow, payloads: Payloads): string | null {
  const eventID = row.last_reason_event_id;

  if (eventID === null) {
    return null;
  }

  const reason = parseEventText(getOpened(payloads, eventID), eventID, 'reason');

  if (reason.kind === 'damaged') {
    throw new Error(`reminder ${row.reminder_id} has an unreadable reason: ${reason.detail}`);
  }

  return reason.kind === 'present' ? reason.text : null;
}

// An occurrence imported as already delivered has a delivered event with no receipt.
function findReceipt(row: ReminderRow, payloads: Payloads): string | null {
  if (row.receipt_event_id === null) {
    return null;
  }

  const opened = getOpened(payloads, row.receipt_event_id);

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
