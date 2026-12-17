import type { KeyStoreTables } from '@heynixie/log/records';
import { startWriter } from '@heynixie/log/storage';

// Adds one key row that no deployment key unwraps, as a key store mixed from another installation
// would hold. The key store takes no write transaction, so the row goes in through v1's writer.
export async function seedTestExtraRecordKey(sourceDir: string): Promise<void> {
  const writer = await startWriter({ dataDir: sourceDir });

  try {
    await writer.keys
      .$extendTables<KeyStoreTables>()
      .insertInto('record_keys')
      .values({ key_id: crypto.randomUUID(), wrapped: new Uint8Array(40) })
      .execute();
  } finally {
    await writer.stop();
  }
}
