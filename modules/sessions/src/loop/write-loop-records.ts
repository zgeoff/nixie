import type { LogRecord, LogTables, RecordInput, WriteTransaction } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { modelMessageCodec, modelRequestEndedCodec } from '@heynixie/models';
import { requireLease } from '@heynixie/tasks/runner';
import type { StepInput, TasksContext } from '@heynixie/tasks/task';
import { sql } from 'kysely';

export interface LoopWrite {
  // throws when the step may store nothing more; it runs after the lease check
  readonly requireUncut: (tx: WriteTransaction) => Promise<void>;

  // with it, the records go in only while no message and no end names that request
  readonly openRequest?: number;
}

// Writes the records in one transaction that first checks the step's lease and its cut. With
// `openRequest`, a request ends once whichever step started it; it gives null when the request has
// ended.
export function writeLoopRecords(
  context: Pick<TasksContext, 'clock' | 'log'>,
  input: Pick<StepInput, 'lease' | 'taskID'>,
  records: readonly RecordInput[],
  write: LoopWrite,
): Promise<readonly LogRecord[] | null> {
  return withWriteTransaction(context.log.writer, async (tx) => {
    await requireLease(tx, input.lease, context.clock.now());

    await write.requireUncut(tx);

    const openRequest = write.openRequest;
    const isEnded = openRequest === undefined ? false : await probeRequestEnded(tx, openRequest);

    if (isEnded) {
      return null;
    }

    return writeRecordsInTransaction(
      tx,
      context.log,
      records.map((record) => ({ ...record, thread: input.taskID })),
    );
  });
}

async function probeRequestEnded(tx: WriteTransaction, request: number): Promise<boolean> {
  const row = await tx
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('sequence')
    .where('kind', 'in', [modelMessageCodec.kind, modelRequestEndedCodec.kind])
    .where(sql`json_extract(payload, '$.request')`, '=', request)
    .limit(1)
    .executeTakeFirst();

  return row !== undefined;
}
