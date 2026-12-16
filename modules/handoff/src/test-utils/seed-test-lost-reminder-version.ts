import { startDatabase } from '@heynixie/db/database';
import { getDataFilePath } from '@heynixie/log/storage';
import { sql } from 'kysely';

// Drops a reminder version that a record still names. v1's own code never makes this state, so the row changes directly.
export async function seedTestLostReminderVersion(sourceDir: string, hash: string): Promise<void> {
  const db = startDatabase(getDataFilePath(sourceDir, 'nixie.db'));

  try {
    await sql`delete from reminder_versions where reminder_hash = ${hash}`.execute(db);
  } finally {
    await db.destroy();
  }
}
