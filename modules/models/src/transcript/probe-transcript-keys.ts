import type { KeyStoreTables, Log, LogTables } from '@heynixie/log/records';
import { transcriptKeyKinds } from './constants';

// SQLite caps the parameters of one statement.
const chunkSize = 500;

// True when the key store still holds the key of a transcript record on the thread. A record keeps
// its key ID after the key goes, so the key store answers. The read walks the thread's index, so a
// thread with no transcript, as every older harness's is, costs one short read.
export async function probeTranscriptKeys(
  log: Pick<Log, 'writer'>,
  thread: string,
): Promise<boolean> {
  const rows = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('key_id')
    .where('thread', '=', thread)
    .where('kind', 'in', transcriptKeyKinds)
    .where('key_id', 'is not', null)
    .execute();

  const keyIDs = rows.flatMap((row) => (row.key_id === null ? [] : [row.key_id]));
  const keys = log.writer.keys.$extendTables<KeyStoreTables>();

  for (let start = 0; start < keyIDs.length; start += chunkSize) {
    const held = await keys
      .selectFrom('record_keys')
      .select('key_id')
      .where('key_id', 'in', keyIDs.slice(start, start + chunkSize))
      .limit(1)
      .executeTakeFirst();

    if (held !== undefined) {
      return true;
    }
  }

  return false;
}
