import { withWriteTransaction } from '@heynixie/log/records';
import { startWriter } from '@heynixie/log/storage';
import { sql } from 'kysely';

// Drops a fired one-shot's key from trigger_keys, which the log still shows as fired. v1's own code never makes this state, so the row changes directly, through v1's
// writer on the stopped folder.
export async function seedTestLostTriggerKey(sourceDir: string, key: string): Promise<void> {
  const writer = await startWriter({ dataDir: sourceDir });

  try {
    await withWriteTransaction(writer, async (tx) => {
      await sql`delete from trigger_keys where source_key = ${`schedule\n${key}`}`.execute(tx);
    });
  } finally {
    await writer.stop();
  }
}
