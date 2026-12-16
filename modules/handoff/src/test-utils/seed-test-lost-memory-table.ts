import { withWriteTransaction } from '@heynixie/log/records';
import { startWriter } from '@heynixie/log/storage';
import { sql } from 'kysely';

// Drops the memory_item_keys table, as a damaged or hand-edited copy would. v1's own code never
// makes this state, so the table goes directly, through v1's writer on the stopped folder.
export async function seedTestLostMemoryTable(sourceDir: string): Promise<void> {
  const writer = await startWriter({ dataDir: sourceDir });

  try {
    await withWriteTransaction(writer, async (tx) => {
      await sql`drop table memory_item_keys`.execute(tx);
    });
  } finally {
    await writer.stop();
  }
}
