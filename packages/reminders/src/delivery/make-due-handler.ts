import type { Attempt, Ref, WriteTx } from '@heynixie/core';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { parseReminderRow } from '../state/parse-reminder-row.ts';
import { readEventText } from '../state/read-event-text.ts';
import type { Deliver, Due, DueHandler, DueResult, Received } from '../types.ts';
import { pickDeliveryEvent } from './pick-delivery-event.ts';
import type { DeliveryOutcome, DeliveryStep } from './pick-delivery-event.ts';
import { pickDueStep } from './pick-due-step.ts';

// Runs inside scheduling's transaction for the timer. The receiver runs in a savepoint. A throw or a
// wait rolls back only the receiver's writes, so a message never posts while the reminder waits, and
// the outcome is still recorded in this transaction.
export function makeDueHandler(deliver: Deliver): DueHandler {
  return (tx: WriteTx, due: Due): DueResult => {
    const reminderID = due.payload['reminderID'];

    const found =
      typeof reminderID === 'string'
        ? tx.get('SELECT * FROM reminders_items WHERE reminder_id = ?', reminderID)
        : undefined;

    const row = found === undefined ? undefined : parseReminderRow(found);
    const step = pickDueStep(row, due.payload);

    if (step.kind === 'skip') {
      return { kind: 'done' };
    }

    const source = { type: REMINDER_SUBJECT_TYPE, id: step.row.reminder_id };
    const text = readEventText(tx, step.row.set_event_id, 'text');

    if (text.kind === 'erased') {
      return { kind: 'done' };
    }

    if (text.kind === 'damaged') {
      return recordDelivery(
        tx,
        source,
        pickDeliveryEvent(
          step.row.occurrence_id,
          {
            kind: 'threw',
            error: `the reminder text could not be read: ${text.detail}`,
          },
          due.attempt,
        ),
      );
    }

    const waited: { reason?: string } = {};

    const attempted = tx.attempt((inner) => {
      const received = deliver(inner, { key: due.key, text: text.text, source });

      if (received.kind === 'wait') {
        waited.reason = received.reason;
        throw new Error('the receiver answered wait, so its writes roll back');
      }

      return received;
    });

    const outcome = pickDeliveryOutcome(attempted, waited.reason);

    return recordDelivery(
      tx,
      source,
      pickDeliveryEvent(step.row.occurrence_id, outcome, due.attempt),
    );
  };
}

function recordDelivery(tx: WriteTx, source: Ref, delivery: DeliveryStep): DueResult {
  tx.append({ kind: delivery.event.kind, subject: source, payload: { ...delivery.event.payload } });

  return delivery.result;
}

function pickDeliveryOutcome(
  attempted: Attempt<Received>,
  waitReason: string | undefined,
): DeliveryOutcome {
  if (waitReason !== undefined) {
    return { kind: 'wait', reason: waitReason };
  }

  return attempted.kind === 'threw' ? attempted : attempted.value;
}
