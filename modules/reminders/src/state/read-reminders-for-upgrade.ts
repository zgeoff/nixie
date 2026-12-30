import type { ReadTx } from '@heynixie/kernel';
import type { RemindersScope } from '../types.ts';

// Every reminder that names no thread, whatever its state.
export async function readRemindersForUpgrade(
  tx: Pick<ReadTx<RemindersScope>, 'db'>,
): Promise<readonly string[]> {
  const rows = await tx.db
    .selectFrom('reminders_items')
    .select('reminder_id')
    .where('thread_id', 'is', null)
    .orderBy('set_seq')
    .execute();

  return rows.map((row) => row.reminder_id);
}
