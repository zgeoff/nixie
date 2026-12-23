import type { PayloadOpened, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { ReminderRow, ReminderView, RemindersScope } from '../types.ts';
import { parseReminderEvent } from './parse-reminder-event.ts';
import { parseSetText } from './parse-set-text.ts';

// Opens the text and the receipt for rows the caller already filtered on indexed columns. A damaged
// event fails the read, so a reminder is never shown without its text or silently dropped.
export async function readReminderViews(
  tx: ReadTx<RemindersScope>,
  rows: readonly ReminderRow[],
): Promise<ReminderView[]> {
  const eventIDs = rows.flatMap((row) =>
    [row.set_event_id, row.receipt_event_id].filter((id) => id !== null),
  );

  const payloads = await tx.readPayloads(eventIDs);

  return rows.map((row) => buildReminderView(row, payloads));
}

type Payloads = ReadonlyMap<string, PayloadOpened>;

function buildReminderView(row: ReminderRow, payloads: Payloads): ReminderView {
  const text = parseSetText(getOpened(payloads, row.set_event_id));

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

// An occurrence imported as already delivered has a delivered event with no receipt.
function findReceipt(row: ReminderRow, payloads: Payloads): string | null {
  if (row.receipt_event_id === null) {
    return null;
  }

  const opened = getOpened(payloads, row.receipt_event_id);

  if (opened.kind === 'erased') {
    return null;
  }

  if (opened.kind === 'damaged') {
    throw new Error(`reminder ${row.reminder_id} has an unreadable receipt: ${opened.detail}`);
  }

  const event = parseReminderEvent('reminders.delivered', opened.payload);

  invariant(event.kind === 'reminders.delivered', 'the parser gives back the kind it was given');

  return event.payload.receipt;
}
