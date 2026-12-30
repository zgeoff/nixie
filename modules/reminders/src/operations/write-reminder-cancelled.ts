import type { WriteTx } from '@heynixie/kernel';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';
import type { ReminderPorts, RemindersScope } from '../types.ts';

export async function writeReminderCancelled(
  tx: WriteTx<RemindersScope>,
  ports: Pick<ReminderPorts, 'timers'>,
  reminderID: string,
): Promise<void> {
  const reminder = { type: REMINDER_SUBJECT_TYPE, id: reminderID } as const;

  await ports.timers.cancel(tx.wired, reminderID);
  await tx.append({ kind: 'reminders.cancelled', subject: reminder });
  await tx.withdrawQuestions(reminder);
}
