import type { WriteTx } from '@heynixie/kernel';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';
import type { ReminderPorts, ReminderWhen, RemindersScope } from '../types.ts';

// Sets the reminder's timer, whose key is the reminder's ID for good. The schedule goes to the timers
// as it was given, so they can tell a start date they filled in from another one.
export async function writeReminderTimer(
  tx: WriteTx<RemindersScope>,
  ports: Pick<ReminderPorts, 'timers' | 'readCarriedAfterMs'>,
  reminderID: string,
  when: ReminderWhen,
): Promise<void> {
  const timer = {
    key: reminderID,
    payload: {},
    copies: [{ type: REMINDER_SUBJECT_TYPE, id: reminderID }],
  };

  const afterMs = ports.readCarriedAfterMs?.() ?? tx.nowMs;

  await ('at' in when
    ? ports.timers.at(tx.wired, { ...timer, dueAtMs: when.at })
    : ports.timers.repeat(tx.wired, { ...timer, schedule: when.schedule, afterMs }));
}
