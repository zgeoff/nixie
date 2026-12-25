import type { ReadTx } from '@heynixie/kernel';
import { formatTiming } from '@heynixie/timers';
import { SHOWN_TIMES } from '../constants.ts';
import { pickReminderZone } from '../state/pick-reminder-zone.ts';
import type { ReminderPorts, ReminderWhen, RemindersScope } from '../types.ts';
import type { Changed } from './changed-output.ts';
import { formatLocalTime } from './format-local-time.ts';
import { toReminderID } from './to-reminder-id.ts';

// What a call that sets or changes a reminder returns: its time in words, and its next times.
export async function readChanged(
  tx: ReadTx<RemindersScope>,
  ports: Pick<ReminderPorts, 'timers' | 'readZone'>,
  reminderID: string,
  when: ReminderWhen,
): Promise<Changed> {
  const userZone = await ports.readZone(tx.wired);
  const nextAtMs = await ports.timers.readNext(tx.wired, reminderID, SHOWN_TIMES);

  const zone = pickReminderZone(when, userZone);

  return {
    reminderID: toReminderID(reminderID),
    timing: formatTiming(when, userZone),
    next: nextAtMs.map((atMs) => formatLocalTime(atMs, zone)),
  };
}
