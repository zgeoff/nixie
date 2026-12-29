import type { ReadTx } from '@heynixie/kernel';
import type { RemindersScope } from '../types.ts';

interface OriginalDestination {
  readonly threadID: string;
}

// Keep the same reminder, sealed contents and timer. The caller resolves the original installed
// destination before binding it to old reminder rows and old set actions.
export async function readRemindersForUpgrade(
  tx: Pick<ReadTx<RemindersScope>, 'db'>,
  destination: OriginalDestination,
) {
  const rows = await tx.db
    .selectFrom('reminders_items')
    .select(['reminder_id', 'content_event_id', 'state'])
    .where('thread_id', 'is', null)
    .orderBy('set_seq')
    .execute();

  return rows.map((row) => ({
    reminderID: row.reminder_id,
    contentEventID: row.content_event_id,
    state: row.state,
    destination,
  }));
}
