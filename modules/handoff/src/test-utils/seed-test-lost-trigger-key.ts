import { startDatabase } from '@heynixie/db/database';
import { getDataFilePath } from '@heynixie/log/storage';
import { sql } from 'kysely';

// Drops a fired one-shot's key from trigger_keys, which the log still shows as fired. v1's own code never makes this state, so the row changes directly.
export async function seedTestLostTriggerKey(sourceDir: string, key: string): Promise<void> {
  const db = startDatabase(getDataFilePath(sourceDir, 'nixie.db'));

  try {
    await sql`delete from trigger_keys where source_key = ${`schedule\n${key}`}`.execute(db);
  } finally {
    await db.destroy();
  }
}
