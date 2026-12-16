import { startDatabase } from '@heynixie/db/database';
import { getDataFilePath } from '@heynixie/log/storage';
import { sql } from 'kysely';

// Adds one key row to a stopped folder's key store, as a later v1 run that sealed a record would.
export async function seedTestExtraRecordKey(sourceDir: string): Promise<void> {
  const keys = startDatabase(getDataFilePath(sourceDir, 'keys.db'));

  try {
    await sql`insert into record_keys (key_id, wrapped) values (${crypto.randomUUID()}, ${new Uint8Array(40)})`.execute(
      keys,
    );
  } finally {
    await keys.destroy();
  }
}
