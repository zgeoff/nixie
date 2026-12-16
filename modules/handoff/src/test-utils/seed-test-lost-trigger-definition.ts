import { startDatabase } from '@heynixie/db/database';
import { getDataFilePath } from '@heynixie/log/storage';
import { sql } from 'kysely';

// Drops a live reminder's trigger definition, so the projection falls behind the log. v1's own code never makes this state, so the row changes directly.
export async function seedTestLostTriggerDefinition(
  sourceDir: string,
  definitionID: string,
): Promise<void> {
  const db = startDatabase(getDataFilePath(sourceDir, 'nixie.db'));

  try {
    await sql`delete from trigger_definitions where definition_id = ${definitionID}`.execute(db);
  } finally {
    await db.destroy();
  }
}
