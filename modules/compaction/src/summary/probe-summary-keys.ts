import type { KeyStoreTables, Log, LogTables } from '@heynixie/log/records';

// True when the key store still holds the key of a summary on the thread. A record keeps its key ID
// after the key goes, so the key store answers.
export async function probeSummaryKeys(log: Pick<Log, 'writer'>, thread: string): Promise<boolean> {
  const rows = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('key_id')
    .where('thread', '=', thread)
    .where('kind', '=', 'model.session_summarized')
    .where('key_id', 'is not', null)
    .execute();

  const keyIDs = rows.flatMap((row) => (row.key_id === null ? [] : [row.key_id]));

  if (keyIDs.length === 0) {
    return false;
  }

  const held = await log.writer.keys
    .$extendTables<KeyStoreTables>()
    .selectFrom('record_keys')
    .select('key_id')
    .where('key_id', 'in', keyIDs)
    .limit(1)
    .executeTakeFirst();

  return held !== undefined;
}
