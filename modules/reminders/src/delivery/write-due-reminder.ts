import type { Deliver, DeliveryItem } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import type { DueResult, DueTime } from '@heynixie/timers';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { readEventText } from '../state/read-event-text.ts';
import type { RemindersScope } from '../types.ts';
import { formatLateLine } from './format-late-line.ts';
import { pickDeliveryEvent } from './pick-delivery-event.ts';
import type { DeliveryOutcome, DeliveryStep } from './pick-delivery-event.ts';
import { pickDueStep } from './pick-due-step.ts';

export interface DueReminderPorts {
  readonly deliver: Deliver;

  // The owner's zone, for the time a late reminder was set for.
  readonly zone: string;
}

// Runs in the timer's own transaction. The receiver is a port with its own savepoint: a wait or a
// throw rolls back only the receiver's writes, so a message never posts while the reminder waits,
// and this transaction still records the outcome.
export async function writeDueReminder(
  tx: WriteTx<RemindersScope>,
  due: DueTime,
  ports: DueReminderPorts,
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

  const lateLine = formatLateLine({
    dueAtMs: due.dueAtMs,
    arrivedAtMs: tx.nowMs,
    zone: ports.zone,
  });

  const outcome: DeliveryOutcome =
    text.kind === 'damaged'
      ? { kind: 'threw', error: `the reminder text could not be read: ${text.detail}` }
      : await runDelivery(tx, ports.deliver, {
          key: due.key,
          text: lateLine === null ? text.text : `${text.text}\n\n${lateLine}`,
          source,
        });

  return writeDelivery(tx, source, pickDeliveryEvent(step.row.occurrence_id, outcome, due.attempt));
}

async function runDelivery(
  tx: WriteTx<RemindersScope>,
  deliver: Deliver,
  item: DeliveryItem,
): Promise<DeliveryOutcome> {
  try {
    return await deliver(tx.wired, item);
  } catch (error) {
    return { kind: 'threw', error: String(error) };
  }
}

interface ReminderSubject {
  readonly type: typeof REMINDER_SUBJECT_TYPE;
  readonly id: string;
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
