import type { ReadTx } from '@heynixie/kernel';
import type { ReminderRow, RemindersScope } from '../types.ts';

export function readReminderRow(
  tx: Pick<ReadTx<RemindersScope>, 'db'>,
  reminderID: string,
): Promise<ReminderRow | undefined> {
  return tx.db
    .selectFrom('reminders_items')
    .selectAll()
    .where('reminder_id', '=', reminderID)
    .executeTakeFirst();
}
