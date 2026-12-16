import type { RemindersTables } from '@heynixie/reminders';
import type { Kysely } from 'kysely';

// The note of the v1 reminder version a hash names. The runtime reads the one column it needs,
// so it loads none of v1's reminder code.
export async function readReminderNote(db: Kysely<unknown>, hash: string): Promise<string | null> {
  const row = await db
    .$extendTables<RemindersTables>()
    .selectFrom('reminder_versions')
    .select('note')
    .where('reminder_hash', '=', hash)
    .executeTakeFirst();

  return row?.note ?? null;
}
