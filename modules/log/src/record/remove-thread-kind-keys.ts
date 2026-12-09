import { removeKeyIDs } from '../key/remove-key-ids';
import type { ErasableRecordKind, Log, LogTables } from '../types';
import { withWriteTransaction } from './with-write-transaction';

export interface ThreadKindKeys {
  readonly thread: string;
  readonly kinds: readonly [ErasableRecordKind, ...ErasableRecordKind[]];

  // the first sequence whose record keeps its key, or null to remove the key of every record
  readonly beforeSequence: number | null;
}

// Removes the key of every record of the kinds on the thread before the sequence, with one key-store
// checkpoint. A thread that holds no such record costs one read, and no write transaction or
// checkpoint.
export async function removeThreadKindKeys(
  log: Pick<Log, 'writer'>,
  target: ThreadKindKeys,
): Promise<number> {
  const beforeSequence = target.beforeSequence;

  const query = log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('key_id')
    .distinct()
    .where('thread', '=', target.thread)
    .where('kind', 'in', target.kinds)
    .where('key_id', 'is not', null);

  const rows = await (
    beforeSequence === null ? query : query.where('sequence', '<', beforeSequence)
  ).execute();

  const keyIDs = rows.flatMap((row) => (row.key_id === null ? [] : [row.key_id]));

  if (keyIDs.length === 0) {
    return 0;
  }

  // a writer that lost its epoch removes no key
  await withWriteTransaction(log.writer, () => Promise.resolve());

  return removeKeyIDs(log, keyIDs);
}
