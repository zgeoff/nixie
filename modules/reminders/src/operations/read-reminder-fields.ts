import type { DescriptionField, ReadTx } from '@heynixie/kernel';
import { readEventText } from '../state/read-event-text.ts';
import type { RemindersScope } from '../types.ts';

// The fields a question shows for an existing reminder: its words and its time in UTC. A reminder
// that is gone shows as gone.
export async function readReminderFields(
  tx: ReadTx<RemindersScope>,
  reminderID: string,
): Promise<readonly DescriptionField[]> {
  const row = await tx.db
    .selectFrom('reminders_items')
    .select(['set_event_id', 'due_at_ms', 'state'])
    .where('reminder_id', '=', reminderID)
    .executeTakeFirst();

  if (row === undefined) {
    return [{ label: 'Reminder', value: 'gone, or not yours to see' }];
  }

  const text = await readEventText(tx, row.set_event_id, 'text');

  return [
    { label: 'Reminder', value: text.kind === 'present' ? text.text : 'its words are gone' },
    { label: 'Due', value: new Date(row.due_at_ms).toISOString() },
    { label: 'State', value: row.state },
  ];
}
