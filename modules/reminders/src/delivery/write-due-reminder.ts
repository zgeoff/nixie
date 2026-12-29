import type { WriteTx } from '@heynixie/kernel';
import type { Threads } from '@heynixie/threads';
import type { DueTime, FeatureTimers } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { pickReminderZone } from '../state/pick-reminder-zone.ts';
import { readReminderContent } from '../state/read-reminder-content.ts';
import { readReminderRow } from '../state/read-reminder-row.ts';
import type { ReminderOptions, RemindersScope } from '../types.ts';
import { formatDueTime } from './format-due-time.ts';
import { formatLateness } from './format-lateness.ts';
import type { reminderDue } from './reminder-due.ts';

export interface DueReminderPorts
  extends Pick<ReminderOptions, 'threadID' | 'readZone' | 'notify'>, Pick<FeatureTimers, 'cancel'> {
  readonly deliver: Threads<{ readonly due: typeof reminderDue }>['deliver'];
}

// Runs in the timer's own transaction, so the message and the record of it commit together. A
// throw rolls both back, and the timer comes due again later.
export async function writeDueReminder(
  tx: WriteTx<RemindersScope>,
  due: DueTime,
  ports: DueReminderPorts,
): Promise<void> {
  const row = await readReminderRow(tx, due.key);

  const reminder = { type: REMINDER_SUBJECT_TYPE, id: due.key } as const;

  if (row === undefined) {
    const isErased = await tx.readIsErased(reminder);

    if (isErased) {
      await ports.cancel(tx.wired, due.key);
    }

    return;
  }

  if (row.state !== 'scheduled') {
    return;
  }

  const content = await readReminderContent(tx, row);
  const userZone = await ports.readZone(tx.wired);

  const zone = content === null ? userZone : pickReminderZone(content.when, userZone);

  const delivered = await ports.deliver(tx.wired, ports.threadID, 'due', {
    key: `${due.key}/${String(due.dueAtMs)}`,
    value: {
      name: content?.name ?? null,
      note: content?.note ?? null,
      setFor: formatDueTime(due.dueAtMs, zone, tx.nowMs),
      late: formatLateness(due.dueAtMs, tx.nowMs),
    },

    wake: true,
    dueAtMs: due.dueAtMs,
  });

  invariant(
    delivered.kind === 'accepted',
    () => `the thread ${ports.threadID} took no reminder: ${delivered.kind}`,
  );

  await ports.notify?.(tx.wired, content?.name ?? 'A reminder is due.');
  await tx.append({ kind: 'reminders.delivered', subject: reminder });

  if (row.repeats === 0) {
    await tx.withdrawQuestions(reminder);
  }
}
