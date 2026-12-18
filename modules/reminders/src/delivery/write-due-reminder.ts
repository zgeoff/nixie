import type { WriteTx } from '@heynixie/kernel';
import type { DueResult, DueTime } from '@heynixie/timers';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { readEventText } from '../state/read-event-text.ts';
import type { RemindersScope } from '../types.ts';
import { pickDeliveryEvent } from './pick-delivery-event.ts';
import type { DeliveryOutcome, DeliveryStep } from './pick-delivery-event.ts';
import { pickDueStep } from './pick-due-step.ts';

interface ReminderSubject {
  readonly type: typeof REMINDER_SUBJECT_TYPE;
  readonly id: string;
}

export interface DueReminder {
  readonly key: string;
  readonly text: string;
  readonly source: ReminderSubject;
}

export type DeliverReminder = (
  item: DueReminder,
) => Promise<Exclude<DeliveryOutcome, { kind: 'threw' }>>;

// Runs in the timer's own transaction. The thread's port has its own savepoint, so a throw rolls
// back only what it wrote, and this transaction still records the outcome.
export async function writeDueReminder(
  tx: WriteTx<RemindersScope>,
  due: DueTime,
  deliver: DeliverReminder,
): Promise<DueResult> {
  const reminderID = due.payload['reminderID'];

  const row =
    typeof reminderID === 'string'
      ? await tx.db
          .selectFrom('reminders_items')
          .selectAll()
          .where('reminder_id', '=', reminderID)
          .executeTakeFirst()
      : undefined;

  const step = pickDueStep(row, due.payload);

  if (step.kind === 'skip') {
    return { kind: 'done' };
  }

  const source = { type: REMINDER_SUBJECT_TYPE, id: step.row.reminder_id } as const;

  const text = await readEventText(tx, step.row.set_event_id, 'text');

  if (text.kind === 'erased') {
    return { kind: 'done' };
  }

  const outcome: DeliveryOutcome =
    text.kind === 'damaged'
      ? { kind: 'threw', error: `the reminder text could not be read: ${text.detail}` }
      : await runDelivery(deliver, { key: due.key, text: text.text, source });

  return writeDelivery(tx, source, pickDeliveryEvent(step.row.occurrence_id, outcome, due.attempt));
}

async function runDelivery(deliver: DeliverReminder, item: DueReminder): Promise<DeliveryOutcome> {
  try {
    return await deliver(item);
  } catch (error) {
    return { kind: 'threw', error: String(error) };
  }
}

async function writeDelivery(
  tx: WriteTx<RemindersScope>,
  source: ReminderSubject,
  delivery: DeliveryStep,
): Promise<DueResult> {
  await tx.append({
    kind: delivery.event.kind,
    subject: source,
    payload: { ...delivery.event.payload },
  });

  return delivery.result;
}
