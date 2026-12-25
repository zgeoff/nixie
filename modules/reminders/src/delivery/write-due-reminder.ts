import type { WiredTx, WriteTx } from '@heynixie/kernel';
import type { Threads } from '@heynixie/threads';
import type { DueTime } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { readSetText } from '../state/read-set-text.ts';
import type { RemindersScope } from '../types.ts';
import { formatLateLine } from './format-late-line.ts';
import { parseDuePayload } from './parse-due-payload.ts';
import { pickDueStep } from './pick-due-step.ts';
import type { reminderDue } from './reminder-due.ts';

export interface DueReminderPorts {
  readonly deliver: Threads<{ readonly due: typeof reminderDue }>['deliver'];

  // The thread that hears it.
  readonly threadID: string;
  readonly readZone: (wired: WiredTx) => Promise<string>;
}

// Runs in the timer's own transaction, so the message and the record of it commit together. A
// throw rolls both back, and the timer comes due again later.
export async function writeDueReminder(
  tx: WriteTx<RemindersScope>,
  due: DueTime,
  ports: DueReminderPorts,
): Promise<void> {
  const payload = parseDuePayload(due.payload);

  const row = await tx.db
    .selectFrom('reminders_items')
    .selectAll()
    .where('reminder_id', '=', payload.reminderID)
    .executeTakeFirst();

  const step = pickDueStep(row, payload);

  if (step.kind === 'skip') {
    return;
  }

  const source = { type: REMINDER_SUBJECT_TYPE, id: step.row.reminder_id } as const;

  const text = await readSetText(tx, step.row.set_event_id);

  if (text.kind === 'erased') {
    return;
  }

  if (text.kind === 'damaged') {
    throw new Error(`the reminder text could not be read: ${text.detail}`);
  }

  const late = formatLateLine({
    dueAtMs: due.dueAtMs,
    arrivedAtMs: tx.nowMs,
    zone: await ports.readZone(tx.wired),
  });

  const delivered = await ports.deliver(tx.wired, ports.threadID, 'due', {
    key: due.key,
    value: { text: text.text, late },
    copies: [source],
    wake: true,
    dueAtMs: due.dueAtMs,
  });

  invariant(
    delivered.kind === 'accepted',
    () => `the thread ${ports.threadID} took no reminder: ${delivered.kind}`,
  );

  await tx.append({
    kind: 'reminders.delivered',
    subject: source,
    copies: [],
    payload: { occurrenceID: step.row.occurrence_id, receipt: delivered.messageID },
  });

  await tx.withdrawQuestions(source);
}
