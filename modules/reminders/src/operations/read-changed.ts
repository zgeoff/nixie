import type { ReadTx } from '@heynixie/kernel';
import { formatTiming } from '@heynixie/timers';
import { SHOWN_TIMES } from '../constants.ts';
import type { ReminderPorts, ReminderWhen, RemindersScope } from '../types.ts';
import type { Changed } from './changed-output.ts';
import { toReminderID } from './to-reminder-id.ts';

// What a call that sets or changes a reminder returns: its time in words, and its next times.
export async function readChanged(
  tx: ReadTx<RemindersScope>,
  ports: Pick<ReminderPorts, 'timers' | 'readZone'>,
  reminderID: string,
  when: ReminderWhen,
): Promise<Changed> {
  const zone = await ports.readZone(tx.wired);
  const nextAtMs = await ports.timers.readNext(tx.wired, reminderID, SHOWN_TIMES);

  return {
    reminderID: toReminderID(reminderID),
    timing: formatTiming(when, zone),
    nextAtMs: [...nextAtMs],
  };
}
