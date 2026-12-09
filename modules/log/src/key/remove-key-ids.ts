import type { KeyStoreTables, Log } from '../types';
import { writeKeyStoreCheckpoint } from './write-key-store-checkpoint';

const chunkSize = 500;

// Deletes the keys in chunks, because SQLite caps the parameters of one statement, then checkpoints
// once, so no removed key stays in the key store's write-ahead log. It checkpoints even when every
// key was gone already, so a removal whose checkpoint was busy finishes on its retry.
export async function removeKeyIDs(
  log: Pick<Log, 'writer'>,
  keyIDs: readonly string[],
): Promise<number> {
  const keys = log.writer.keys.$extendTables<KeyStoreTables>();
  const removed = { keys: 0 };

  for (let start = 0; start < keyIDs.length; start += chunkSize) {
    const deleted = await keys
      .deleteFrom('record_keys')
      .where('key_id', 'in', keyIDs.slice(start, start + chunkSize))
      .executeTakeFirst();

    removed.keys += Number(deleted.numDeletedRows);
  }

  await writeKeyStoreCheckpoint(log, null);

  return removed.keys;
}
