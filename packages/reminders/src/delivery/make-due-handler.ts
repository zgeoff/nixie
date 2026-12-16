import type { WriteTx } from '@heynixie/core';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { parseReminderRow } from '../state/parse-reminder-row.ts';
import type { Deliver, Due, DueHandler, DueResult } from '../types.ts';
import { pickDeliveryEvent } from './pick-delivery-event.ts';
import type { DeliveryOutcome } from './pick-delivery-event.ts';
import { pickDueStep } from './pick-due-step.ts';

// Runs inside scheduling's transaction for the timer. The receiver runs in a savepoint: a throw
// rolls back only the receiver's writes, and the failure is still recorded in this transaction.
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

    const attempted = tx.attempt((inner) =>
      deliver(inner, { key: due.key, text: step.row.text, source }),
    );

    const outcome: DeliveryOutcome = attempted.kind === 'threw' ? attempted : attempted.value;
    const delivery = pickDeliveryEvent(step.row.occurrence_id, outcome, due.attempt);

    tx.append({
      kind: delivery.event.kind,
      subject: source,
      payload: { ...delivery.event.payload },
    });

    return delivery.result;
  };
}
