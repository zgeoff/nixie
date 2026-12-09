import { removeKeyIDs } from '../key/remove-key-ids';
import type { Log, LogTables } from '../types';
import { withWriteTransaction } from './with-write-transaction';

export async function removeThreadKeys(log: Pick<Log, 'writer'>, thread: string): Promise<number> {
  await withWriteTransaction(log.writer, () => Promise.resolve());

  const rows = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('key_id')
    .distinct()
    .where('thread', '=', thread)
    .where('key_id', 'is not', null)
    .execute();

  return removeKeyIDs(
    log,
    rows.flatMap((row) => (row.key_id === null ? [] : [row.key_id])),
  );
}
