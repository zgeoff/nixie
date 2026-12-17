import { withWriteTransaction } from '@heynixie/log/records';
import { startWriter } from '@heynixie/log/storage';
import { sql } from 'kysely';

// Drops a live reminder's trigger definition, so the projection falls behind the log. v1's own code never makes this state, so the row changes directly, through v1's
// writer on the stopped folder.
export async function seedTestLostTriggerDefinition(
  sourceDir: string,
  definitionID: string,
): Promise<void> {
  const writer = await startWriter({ dataDir: sourceDir });

  try {
    await withWriteTransaction(writer, async (tx) => {
      await sql`delete from trigger_definitions where definition_id = ${definitionID}`.execute(tx);
    });
  } finally {
    await writer.stop();
  }
}
