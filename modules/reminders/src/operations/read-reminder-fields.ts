import type { DescriptionField, ReadTx } from '@heynixie/kernel';
import { formatDueTime } from '../delivery/format-due-time.ts';
import { readReminderContent } from '../state/read-reminder-content.ts';
import { readReminderRow } from '../state/read-reminder-row.ts';
import type { ReminderPorts, RemindersScope } from '../types.ts';
import { buildContentFields } from './build-content-fields.ts';

// The lines a card shows for an existing reminder: its words, its time in words and its next time. A
// reminder that is gone says so.
export async function readReminderFields(
  tx: ReadTx<RemindersScope>,
  ports: Pick<ReminderPorts, 'timers' | 'readZone'>,
  reminderID: string,
): Promise<DescriptionField[]> {
  const row = await readReminderRow(tx, reminderID);

  if (row === undefined) {
    return [{ label: 'Reminder', value: 'gone, or not yours to see' }];
  }

  const content = await readReminderContent(tx, row);
  const zone = await ports.readZone(tx.wired);
  const [nextAtMs = null] = await ports.timers.readNext(tx.wired, row.reminder_id, 1);

  if (content === null) {
    return [
      { label: 'Reminder', value: "its words can't be read" },
      ...(nextAtMs === null
        ? []
        : [{ label: 'Next time', value: formatDueTime(nextAtMs, zone, tx.nowMs) }]),
    ];
  }

  return buildContentFields(content, { zone, nowMs: tx.nowMs, nextAtMs, edited: [] });
}
