import { buildOwner } from '@heynixie/storage';
import type { ReadTransaction } from '@heynixie/storage';

interface RemindersRefusal {
  readonly kind: 'refused';
  readonly reason: 'waiting-reminders';
  readonly detail: string;
}

interface ReminderTables {
  reminders_items: { state: string };

  // SQLite's own list of what a store holds, which says whether the table is there.
  sqlite_schema: { type: string; name: string };
}

const REMINDERS_OWNER = buildOwner<ReminderTables>('reminders', []);

const DETAIL =
  'this store holds reminders that are still waiting, and this release has no reminders, so none of them would come. Start release 0.213.0, move each one as https://github.com/zgeoff/nixie/blob/main/docs/guides/move-reminders-to-triggers.md says, and then start this release again';

// The refusal for a store with a reminder that still waits, or null for a store that nixie can start.
export async function readRemindersRefusal(tx: ReadTransaction): Promise<RemindersRefusal | null> {
  const db = REMINDERS_OWNER.toTables(tx);

  const table = await db
    .selectFrom('sqlite_schema')
    .select('name')
    .where('type', '=', 'table')
    .where('name', '=', 'reminders_items')
    .executeTakeFirst();

  if (table === undefined) {
    return null;
  }

  // A reminder that a pause holds back is still scheduled.
  const waiting = await db
    .selectFrom('reminders_items')
    .select('state')
    .where('state', '=', 'scheduled')
    .executeTakeFirst();

  return waiting === undefined
    ? null
    : { kind: 'refused', reason: 'waiting-reminders', detail: DETAIL };
}
