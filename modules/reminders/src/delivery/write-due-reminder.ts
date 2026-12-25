import type { WriteTx } from '@heynixie/kernel';
import type { Threads } from '@heynixie/threads';
import type { DueTime } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { readReminderContent } from '../state/read-reminder-content.ts';
import { readReminderRow } from '../state/read-reminder-row.ts';
import type { ReminderContent, ReminderOptions, RemindersScope } from '../types.ts';
import { formatDueTime } from './format-due-time.ts';
import { formatLateness } from './format-lateness.ts';
import type { reminderDue } from './reminder-due.ts';

export interface DueReminderPorts extends Pick<ReminderOptions, 'threadID' | 'readZone'> {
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

  if (row?.state !== 'scheduled') {
    return;
  }

  const reminder = { type: REMINDER_SUBJECT_TYPE, id: row.reminder_id } as const;

  const content = await readReminderContent(tx, row);
  const userZone = await ports.readZone(tx.wired);

  const zone = findOwnZone(content) ?? userZone;

  const delivered = await ports.deliver(tx.wired, ports.threadID, 'due', {
    key: `${due.key}/${String(due.dueAtMs)}`,
    value: {
      name: content?.name ?? null,
      note: content?.note ?? null,
      setFor: formatDueTime(due.dueAtMs, zone, tx.nowMs),
      late: formatLateness(due.dueAtMs, tx.nowMs),
    },
    copies: [reminder],
    wake: true,
    dueAtMs: due.dueAtMs,
  });

  invariant(
    delivered.kind === 'accepted',
    () => `the thread ${ports.threadID} took no reminder: ${delivered.kind}`,
  );

  await tx.append({ kind: 'reminders.delivered', subject: reminder, payload: {} });

  if (row.repeats === 0) {
    await tx.withdrawQuestions(reminder);
  }
}

// The zone that the schedule names, or null for one in the user's zone.
function findOwnZone(content: ReminderContent | null): string | null {
  if (content === null || 'at' in content.when) {
    return null;
  }

  const zone = content.when.schedule.zone;

  return zone === 'owner' ? null : zone;
}
