import { startDatabase } from '@heynixie/db/database';
import { getDataFilePath } from '@heynixie/log/storage';
import { sql } from 'kysely';

// Re-arms a fired one-shot, as a restore of an older copy of the projection would. v1's own code never makes this state, so the row changes directly.
export async function seedTestRearmedDefinition(
  sourceDir: string,
  definitionID: string,
  hash: string,
): Promise<void> {
  const db = startDatabase(getDataFilePath(sourceDir, 'nixie.db'));

  try {
    await sql`update trigger_definitions set definition_hash = ${hash} where definition_id = ${definitionID}`.execute(
      db,
    );
  } finally {
    await db.destroy();
  }
}
