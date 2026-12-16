import { withWriteTransaction } from '@heynixie/log/records';
import { startWriter } from '@heynixie/log/storage';
import { sql } from 'kysely';

// Re-arms a fired one-shot, as a restore of an older copy of the projection would. v1's own code never makes this state, so the row changes directly, through v1's
// writer on the stopped folder.
export async function seedTestRearmedDefinition(
  sourceDir: string,
  definitionID: string,
  hash: string,
): Promise<void> {
  const writer = await startWriter({ dataDir: sourceDir });

  try {
    await withWriteTransaction(writer, async (tx) => {
      await sql`update trigger_definitions set definition_hash = ${hash} where definition_id = ${definitionID}`.execute(
        tx,
      );
    });
  } finally {
    await writer.stop();
  }
}
