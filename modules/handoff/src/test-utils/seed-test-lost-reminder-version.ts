import { withWriteTransaction } from '@heynixie/log/records';
import { startWriter } from '@heynixie/log/storage';
import { sql } from 'kysely';

// Drops a reminder version that a record still names. v1's own code never makes this state, so the row changes directly, through v1's
// writer on the stopped folder.
export async function seedTestLostReminderVersion(sourceDir: string, hash: string): Promise<void> {
  const writer = await startWriter({ dataDir: sourceDir });

  try {
    await withWriteTransaction(writer, async (tx) => {
      await sql`delete from reminder_versions where reminder_hash = ${hash}`.execute(tx);
    });
  } finally {
    await writer.stop();
  }
}
