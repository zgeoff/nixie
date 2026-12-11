import type { Log, RecordKind } from '@heynixie/log/records';
import { removeRecordKey } from '@heynixie/log/records';

// Mapped types, because Kysely's table map needs the index signature that an interface lacks.
type RecordTables = Readonly<{
  records: {
    readonly sequence: number;
    readonly thread: string | null;
    readonly kind: RecordKind;
    readonly key_id: string | null;
  };
}>;

// Removes the keys of the thread's summaries before the sequence, or of every summary when it is
// null.
export async function removeSummaryKeys(
  log: Pick<Log, 'writer'>,
  taskID: string,
  beforeSequence: number | null,
): Promise<void> {
  const summaries = log.writer.db
    .$extendTables<RecordTables>()
    .selectFrom('records')
    .select('key_id')
    .where('thread', '=', taskID)
    .where('kind', '=', 'model.session_summarized')
    .where('key_id', 'is not', null);

  const bounded =
    beforeSequence === null ? summaries : summaries.where('sequence', '<', beforeSequence);

  const rows = await bounded.orderBy('sequence').execute();

  await rows.reduce(
    (removed, row) =>
      removed.then(() => (row.key_id === null ? undefined : removeRecordKey(log, row.key_id))),
    Promise.resolve(),
  );
}
