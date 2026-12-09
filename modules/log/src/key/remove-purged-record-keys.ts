import { withWriteTransaction } from '../record/with-write-transaction';
import type { Log, LogTables } from '../types';
import { removeKeyIDs } from './remove-key-ids';

const chunkSize = 500;

// A migration that removes records lists their keys, because it cannot reach the key store. This
// deletes those keys, then the rows that listed them, so a start that stops between the two finds
// the rows again and finishes. Returns how many keys it deleted.
export async function removePurgedRecordKeys(log: Pick<Log, 'writer'>): Promise<number> {
  const rows = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('purged_record_keys')
    .select('key_id')
    .execute();

  if (rows.length === 0) {
    return 0;
  }

  const keyIDs = rows.map((row) => row.key_id);

  const removed = await removeKeyIDs(log, keyIDs);

  await withWriteTransaction(log.writer, async (tx) => {
    for (let start = 0; start < keyIDs.length; start += chunkSize) {
      await tx
        .$extendTables<LogTables>()
        .deleteFrom('purged_record_keys')
        .where('key_id', 'in', keyIDs.slice(start, start + chunkSize))
        .execute();
    }
  });

  return removed;
}
