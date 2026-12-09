import type { KeyStoreTables, LogTables, Writer } from '../types';

// Leaves the key store and the list as a migration that removes a record leaves them: the record's
// key still in the key store, and its ID listed for the start-up pass to remove.
export async function seedPurgedRecordKey(
  writer: Pick<Writer, 'db' | 'keys'>,
  keyID: string,
): Promise<void> {
  await writer.keys
    .$extendTables<KeyStoreTables>()
    .insertInto('record_keys')
    .values({ key_id: keyID, wrapped: new Uint8Array([1]) })
    .execute();

  await writer.db
    .$extendTables<LogTables>()
    .insertInto('purged_record_keys')
    .values({ key_id: keyID })
    .execute();
}
